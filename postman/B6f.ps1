. "$PSScriptRoot\generer.ps1"
$mdp = 'Essap@Dev2026'
$hDemo = @{ 'X-Institut-Id' = '{{institutDemoId}}' }
$lot = @()
$attente = @( "setTimeout(function () {}, 3000);" )

function Restaurer($role) {
    @( "pm.environment.set('accessToken', pm.environment.get('${role}Token'));", "pm.environment.set('accessExpireAt', pm.environment.get('${role}Expire'));" )
}
function Connexion($dossier, $role, $identifiant, $numero) {
    Req $dossier ("{0} - Connexion {1}" -f $numero, $identifiant) POST '/api/v1/auth/connexion' -SansAuth `
        -Corps @{ identifiant = $identifiant; motDePasse = $mdp } `
        -Tests @(
            (T-Statut 200),
            "if (j) { pm.environment.set('${role}Token', j.jetonAcces); pm.environment.set('${role}Expire', String(Date.now() + j.expireDansSecondes * 1000)); }"
        )
}
function Cle($nom) { @{ 'Idempotency-Key' = "$nom-{{suffixe}}" } }

# ---------- A. PREPARATION ----------
$lot += Req 'A. Preparation' '01 - Connexion sgac.demo' POST '/api/v1/auth/connexion' -SansAuth `
    -Avant @(
        "var s = String(Date.now()).slice(-8);",
        "pm.environment.set('suffixe', s);",
        "pm.environment.set('telCand', '+2439' + s);",
        "var kin = new Date(Date.now() + 3600000);",
        "pm.environment.set('aujourdhui', kin.toISOString().slice(0, 10));",
        "pm.environment.set('ilYa13', new Date(kin.getTime() - 13 * 86400000).toISOString().slice(0, 10));"
    ) `
    -Corps @{ identifiant = 'sgac.demo'; motDePasse = $mdp } `
    -Tests @(
        (T-Statut 200),
        "if (j) { pm.environment.set('sgacToken', j.jetonAcces); pm.environment.set('sgacExpire', String(Date.now() + j.expireDansSecondes * 1000)); }"
    )

$lot += Req 'A. Preparation' '02 - Question anti-robot' GET '/api/v1/public/inscription/DEMO-LOCAL/captcha' -SansAuth `
    -Tests @(
        (T-Statut 200),
        "if (j) { var m = /(\d+)\s*\+\s*(\d+)/.exec(j.question); pm.environment.set('captchaJeton', j.jeton); pm.environment.set('captchaReponse', String(Number(m[1]) + Number(m[2]))); }"
    )

$lot += Req 'A. Preparation' '03 - Demande dinscription en ligne' POST '/api/v1/public/inscription/DEMO-LOCAL' -SansAuth `
    -Avant $attente `
    -Corps @{
        nom = 'Tresor{{suffixe}}'; postnom = 'Postman'; prenom = 'B6f'; sexe = 'F'; dateNaissance = '2005-04-20'
        etatCivil = 'CELIBATAIRE'; lieuNaissance = 'Kinshasa'; nationalite = 'Congolaise'; telephone = '{{telCand}}'; adresse = 'Gombe'
        contactUrgenceNom = 'Parent Test'; contactUrgenceTelephone = '0899999999'
        dernierDiplome = 'Diplome detat'; anneeObtention = 2023; etablissementOrigine = 'Lycee Postman'; villePaysOrigine = 'Kinshasa / RDC'
        classeCode = 'L1'; captchaJeton = '{{captchaJeton}}'; captchaReponse = '{{captchaReponse}}'
    } `
    -Tests @( (T-Statut 201) )

$lot += Req 'A. Preparation' '04 - Le SGAC retrouve la demande' GET '/api/v1/demandes-inscription?statut=EN_ATTENTE&q={{suffixe}}' `
    -Avant (Restaurer 'sgac') `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('demandeId', j.donnees[0].id); }" )

$lot += Req 'A. Preparation' '05 - Le SGAC finalise : matricule attribue' POST '/api/v1/demandes-inscription/{{demandeId}}/finaliser' `
    -Corps @{ piecesFournies = @('DIPLOME', 'IDENTITE'); faitA = 'Kinshasa' } `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('matricule', j.etudiant.matricule); }" )

$lot += Connexion 'A. Preparation' 'budget' 'budget.demo' '06'

$lot += Req 'A. Preparation' '07 - Fixer le taux a 2900' POST '/api/v1/taux-change' `
    -Corps @{ taux = 2900; confirmer = $true } -Tests @( (T-Statut 201) )

$lot += Req 'A. Preparation' '08 - Guichet : identifiants des frais' GET '/api/v1/paiements/guichet?matricule={{matricule}}' `
    -Tests @(
        (T-Statut 200),
        "if (j) { var f = j.frais; pm.environment.set('fraisInscId', f.filter(function (x) { return x.categorie === 'INSCRIPTION'; })[0].fraisId); pm.environment.set('fraisLaboId', f.filter(function (x) { return x.libelle === 'Frais de laboratoire'; })[0].fraisId); }"
    )

$lot += Req 'A. Preparation' '09 - Inscription : 50 USD en especes (le minerval reste du : retard sur la tranche 1)' POST '/api/v1/paiements' `
    -Entetes (Cle 'tb1') -Corps @{ matricule = '{{matricule}}'; fraisId = '{{fraisInscId}}'; montant = 50; devise = 'USD'; mode = 'ESPECES' } `
    -Tests @( (T-Statut 201), (T-Verif 'Validee' "pm.expect(j.statut).to.eql('VALIDE');") )

$lot += Req 'A. Preparation' '10 - Un compte bancaire en USD' GET '/api/v1/comptes-bancaires?devise=USD&actif=true' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('compteUsdId', j.donnees[0].id); }" )

$lot += Req 'A. Preparation' '11 - Depot bancaire de 40 USD : EN ATTENTE de verification' POST '/api/v1/paiements' `
    -Entetes (Cle 'tb2') `
    -Corps @{ matricule = '{{matricule}}'; fraisId = '{{fraisLaboId}}'; montant = 40; devise = 'USD'; mode = 'BANQUE'; reference = 'TB-{{suffixe}}'; compteBancaireId = '{{compteUsdId}}' } `
    -Tests @( (T-Statut 201), (T-Verif 'En attente' "pm.expect(j.statut).to.eql('EN_ATTENTE');"), (T-Garder 'paiementAttenteId' 'j.id') )

$lot += Req 'A. Preparation' '12 - Categories de depenses' GET '/api/v1/depenses/categories' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('catAutresId', String(j.filter(function (c) { return c.libelle === 'Autres'; })[0].id)); }" )

$lot += Req 'A. Preparation' '13 - Depense de 15 USD : EN ATTENTE de validation' POST '/api/v1/depenses' `
    -Entetes (Cle 'tb3') `
    -Corps @{ categorieId = '{{catAutresId}}'; libelle = 'Depense test tableau de bord'; beneficiaire = 'Fournisseur Test'; montant = 15; devise = 'USD'; mode = 'ESPECES' } `
    -Tests @( (T-Statut 201), (T-Verif 'En attente' "pm.expect(j.statut).to.eql('EN_ATTENTE');"), (T-Garder 'depenseAttenteId' 'j.id') )

$lot += Connexion 'A. Preparation' 'dg' 'dg.demo' '14'

$lot += Req 'A. Preparation' '15 - Identifiant de lInstitut DEMO-LOCAL' GET '/api/v1/instituts?q=DEMO-LOCAL' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('institutDemoId', String(j.donnees[0].id)); }" )

# ---------- B. LE TABLEAU DE BORD ----------
$lot += Req 'B. Tableau de bord' '16 - Le tableau de bord (DG)' GET '/api/v1/tresorerie/tableau-de-bord' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Date du jour, annee scolaire, institut' "pm.expect(j.date).to.eql(pm.environment.get('aujourdhui')); pm.expect(j.anneeScolaire.libelle).to.be.a('string'); pm.expect(j.institut.nom).to.be.a('string'); pm.environment.set('institutNomLocal', j.institut.nom);"),
        (T-Verif 'Taux de change courant : 2900' "pm.expect(j.taux.courant).to.eql('2900.000000'); pm.expect(j.taux.depuis).to.be.a('string');"),
        (T-Verif 'Soldes : par poche, solde = entrees - sorties' "pm.expect(j.soldes.totaux.length).to.be.at.least(1); pm.expect(j.soldes.poches.every(function (p) { return Math.abs(Number(p.solde) - (Number(p.entrees) - Number(p.sorties))) < 0.005; })).to.eql(true);"),
        (T-Verif 'Aujourdhui : au moins le paiement de 50 USD' "var u = j.aujourdhui.parDevise.filter(function (d) { return d.devise === 'USD'; })[0]; pm.expect(j.aujourdhui.operations).to.be.at.least(1); pm.expect(Number(u.recettes)).to.be.at.least(50);"),
        (T-Verif 'Le mois contient aujourdhui' "pm.expect(Number(j.moisEnCours.consolide.recettes) + 0.011).to.be.at.least(Number(j.aujourdhui.consolide.recettes)); pm.expect(j.moisEnCours.du.slice(8)).to.eql('01'); pm.expect(j.moisEnCours.au).to.eql(pm.environment.get('aujourdhui'));"),
        (T-Verif '14 jours : de J-13 a aujourdhui, le dernier point = aujourdhui' "var f = j.flux14Jours; pm.expect(f.length).to.eql(14); pm.expect(f[0].cle).to.eql(pm.environment.get('ilYa13')); pm.expect(f[13].cle).to.eql(pm.environment.get('aujourdhui')); pm.expect(f[13].recettes.equivalentUsd).to.eql(j.aujourdhui.consolide.recettes); pm.expect(f[13].depenses.equivalentUsd).to.eql(j.aujourdhui.consolide.depenses);"),
        (T-Verif 'La repartition par mode retombe sur le total du mois' "function s(l) { return l.reduce(function (t, x) { return t + Number(x.equivalentUsd); }, 0); } pm.expect(Math.abs(s(j.moisEnCours.recettesParMode) - Number(j.moisEnCours.consolide.recettes))).to.be.below(0.011); pm.expect(Math.abs(s(j.moisEnCours.depensesParMode) - Number(j.moisEnCours.consolide.depenses))).to.be.below(0.011);"),
        (T-Verif 'Impayes : la classe L1 a un etudiant en retard (100 USD) et au moins 300 USD de reste' "var l = j.impayes.parClasse.filter(function (c) { return c.classe.indexOf('L1') === 0; })[0]; pm.expect(l.etudiantsEnRetard).to.be.at.least(1); pm.expect(Number(l.retardUsd)).to.be.at.least(100); pm.expect(Number(l.resteUsd)).to.be.at.least(300);"),
        (T-Verif 'Impayes : les totaux sont la somme des classes' "var p = j.impayes.parClasse; function s(k) { return p.reduce(function (t, c) { return t + Number(c[k]); }, 0); } pm.expect(s('etudiants')).to.eql(j.impayes.totaux.etudiants); pm.expect(Math.abs(s('resteUsd') - Number(j.impayes.totaux.resteUsd))).to.be.below(0.011); pm.expect(Math.abs(s('retardUsd') - Number(j.impayes.totaux.retardUsd))).to.be.below(0.011);"),
        (T-Verif 'Echeances : triees, dans les 30 jours, montants positifs' "var h = j.impayes.horizonJours; pm.expect(h).to.eql(30); var deb = Date.parse(pm.environment.get('aujourdhui') + 'T00:00:00Z'); var ok = j.impayes.echeances.every(function (e, i, a) { var t = Date.parse(e.date + 'T00:00:00Z'); return t >= deb && t <= deb + h * 86400000 && Number(e.montant) > 0 && e.etudiants >= 1 && (i === 0 || a[i - 1].date <= e.date); }); pm.expect(ok).to.eql(true);"),
        (T-Verif 'Alertes : un paiement et une depense en attente, cloture, soldes negatifs' "var a = j.alertes; pm.expect(a.paiementsEnAttente.nombre).to.be.at.least(1); var u = a.paiementsEnAttente.parDevise.filter(function (d) { return d.devise === 'USD'; })[0]; pm.expect(Number(u.montant)).to.be.at.least(40); pm.expect(a.depensesEnAttente.nombre).to.be.at.least(1); pm.expect(a.clotureEnRetard).to.be.a('boolean'); pm.expect(a).to.have.property('derniereCloture'); pm.expect(a.soldesNegatifs).to.be.an('array');")
    )

$lot += Req 'B. Tableau de bord' '17 - Echeances a 120 jours' GET '/api/v1/tresorerie/tableau-de-bord?jours=120' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Horizon de 120 jours, echeances dans la fenetre' "var h = j.impayes.horizonJours; pm.expect(h).to.eql(120); var deb = Date.parse(pm.environment.get('aujourdhui') + 'T00:00:00Z'); pm.expect(j.impayes.echeances.every(function (e) { var t = Date.parse(e.date + 'T00:00:00Z'); return t >= deb && t <= deb + h * 86400000; })).to.eql(true);")
    )

$lot += Req 'B. Tableau de bord' '18 - 3 jours (trop court) = 400' GET '/api/v1/tresorerie/tableau-de-bord?jours=3' -Entetes $hDemo -Tests @( (T-Statut 400) )
$lot += Req 'B. Tableau de bord' '19 - 500 jours (trop long) = 400' GET '/api/v1/tresorerie/tableau-de-bord?jours=500' -Entetes $hDemo -Tests @( (T-Statut 400) )
$lot += Req 'B. Tableau de bord' '20 - Nombre de jours invalide = 400' GET '/api/v1/tresorerie/tableau-de-bord?jours=abc' -Entetes $hDemo -Tests @( (T-Statut 400) )

# ---------- C. LES FLUX (journal de caisse) ----------
$lot += Req 'C. Flux' '21 - Le journal : 5 lignes, avec les totaux par devise' GET '/api/v1/tresorerie/flux?limite=5' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Cinq lignes au plus, avec leurs champs' "pm.expect(j.donnees.length).to.be.at.most(5); var m = j.donnees[0]; ['id', 'operationLe', 'sens', 'type', 'montant', 'devise', 'mode', 'libelle'].forEach(function (k) { pm.expect(m).to.have.property(k); });"),
        (T-Verif 'Totaux : USD puis FC' "pm.expect(j.totaux.map(function (t) { return t.devise; })).to.eql(['USD', 'FC']);")
    )

$lot += Req 'C. Flux' '22 - Filtre : les encaissements' GET '/api/v1/tresorerie/flux?type=ENCAISSEMENT&limite=50' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Tous des encaissements, en entree' "pm.expect(j.donnees.length).to.be.above(0); pm.expect(j.donnees.every(function (m) { return m.type === 'ENCAISSEMENT' && m.sens === 'ENTREE'; })).to.eql(true);") )

$lot += Req 'C. Flux' '23 - Filtre : les sorties en USD' GET '/api/v1/tresorerie/flux?sens=SORTIE&devise=USD&limite=50' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Toutes en sortie et en USD' "pm.expect(j.donnees.every(function (m) { return m.sens === 'SORTIE' && m.devise === 'USD'; })).to.eql(true);") )

$lot += Req 'C. Flux' '24 - Recherche par matricule : le paiement de 50 USD' GET '/api/v1/tresorerie/flux?q={{matricule}}&limite=50' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Toutes les lignes concernent ce matricule' "pm.expect(j.pagination.total).to.be.at.least(1); pm.expect(j.donnees.every(function (m) { return m.libelle.indexOf(pm.environment.get('matricule')) >= 0; })).to.eql(true);"),
        (T-Verif 'Lencaissement de 50.00 USD est la, rattache a son paiement' "var e = j.donnees.filter(function (m) { return m.montant === '50.00' && m.devise === 'USD' && m.type === 'ENCAISSEMENT'; })[0]; pm.expect(e.paiementId).to.be.a('string'); pm.expect(e.depenseId).to.eql(null);")
    )

$lot += Req 'C. Flux' '25 - Les totaux couvrent toute la selection du jour' GET '/api/v1/tresorerie/flux?du={{aujourdhui}}&au={{aujourdhui}}&devise=USD&limite=100' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Net = entrees - sorties' "var t = j.totaux.filter(function (x) { return x.devise === 'USD'; })[0]; pm.expect(Math.abs(Number(t.entrees) - Number(t.sorties) - Number(t.net))).to.be.below(0.011);"),
        (T-Verif 'Si une seule page : la somme des lignes (signees) = le net' "var t = j.totaux.filter(function (x) { return x.devise === 'USD'; })[0]; if (j.pagination.total <= 100) { var net = j.donnees.reduce(function (s, m) { return s + (m.sens === 'ENTREE' ? 1 : -1) * Number(m.montant); }, 0); pm.expect(Math.abs(net - Number(t.net))).to.be.below(0.011); }")
    )

$lot += Req 'C. Flux' '26 - Type inconnu = 400' GET '/api/v1/tresorerie/flux?type=VOL' -Entetes $hDemo -Tests @( (T-Statut 400) )
$lot += Req 'C. Flux' '27 - Date invalide = 400' GET '/api/v1/tresorerie/flux?du=hier' -Entetes $hDemo -Tests @( (T-Statut 400) )

# ---------- D. NETTOYAGE : on annule ce qui etait en attente ----------
$lot += Req 'D. Nettoyage' '28 - Le Budget annule le depot en attente' POST '/api/v1/paiements/{{paiementAttenteId}}/annuler' `
    -Avant (Restaurer 'budget') -Corps @{ motif = 'Nettoyage du test du tableau de bord' } `
    -Tests @( (T-Statut 200), (T-Verif 'Annule' "pm.expect(j.statut).to.eql('ANNULE');") )

$lot += Req 'D. Nettoyage' '29 - Le Budget annule la depense en attente' POST '/api/v1/depenses/{{depenseAttenteId}}/annuler' `
    -Corps @{ motif = 'Nettoyage du test du tableau de bord' } `
    -Tests @( (T-Statut 200), (T-Verif 'Annulee' "pm.expect(j.statut).to.eql('ANNULEE');") )

# ---------- E. ROLES ----------
$lot += Req 'E. Roles' '30 - Le Budget ne voit PAS le tableau de bord = 403' GET '/api/v1/tresorerie/tableau-de-bord' -Tests @( (T-Statut 403) )
$lot += Req 'E. Roles' '31 - Le Budget ne voit PAS les flux = 403' GET '/api/v1/tresorerie/flux' -Tests @( (T-Statut 403) )

$lot += Req 'E. Roles' '32 - Le SGAC voit le tableau de bord' GET '/api/v1/tresorerie/tableau-de-bord' `
    -Avant (Restaurer 'sgac') -Tests @( (T-Statut 200), (T-Verif 'Impayes et soldes presents' "pm.expect(j.impayes.parClasse).to.be.an('array'); pm.expect(j.soldes.poches).to.be.an('array');") )
$lot += Req 'E. Roles' '33 - Le SGAC voit les flux' GET '/api/v1/tresorerie/flux?limite=5' -Tests @( (T-Statut 200) )
$lot += Req 'E. Roles' '34 - SANS jeton = 401' GET '/api/v1/tresorerie/tableau-de-bord' -SansAuth -Tests @( (T-Statut 401) )

# ---------- F. ISOLATION ----------
$lot += Connexion 'F. Isolation' 'demob' 'sgac.demob' '35'

$lot += Req 'F. Isolation' '36 - Le tableau de bord de DEMO-B est celui de DEMO-B' GET '/api/v1/tresorerie/tableau-de-bord' `
    -Tests @( (T-Statut 200), (T-Verif 'Un autre institut' "pm.expect(j.institut.nom).to.not.eql(pm.environment.get('institutNomLocal'));") )

$lot += Req 'F. Isolation' '37 - Les flux de DEMO-B ne contiennent rien de DEMO-LOCAL' GET '/api/v1/tresorerie/flux?q={{matricule}}' `
    -Tests @( (T-Statut 200), (T-Verif 'Aucune ligne' "pm.expect(j.pagination.total).to.eql(0);") )

Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B6f (tableau de bord de tresorerie et flux)' -Requetes $lot -Sortie 'postman/B6f-Tresorerie.postman_collection.json'