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

# Les invariants : chaque analyse redonne le total consolide, les resultats sont coherents (tolerance : 1 centime)
$invariants = @(
    "var tol = 0.011;",
    "function n(x) { return Number(x); }",
    "function somme(l) { return l.reduce(function (s, x) { return s + n(x.equivalentUsd); }, 0); }",
    "function sommeUsd(l) { return l.reduce(function (s, x) { return s + n(x.enUsd); }, 0); }",
    "var c = j.consolide;",
    "pm.expect(Math.abs(n(c.recettes) - n(c.depenses) - n(c.resultat))).to.be.below(tol);",
    "j.parDevise.forEach(function (d) { pm.expect(Math.abs(n(d.recettes) - n(d.depenses) - n(d.resultat))).to.be.below(tol); });",
    "pm.expect(Math.abs(somme(j.recettes.parCategorie) - n(c.recettes))).to.be.below(tol);",
    "pm.expect(Math.abs(somme(j.recettes.parClasse) - n(c.recettes))).to.be.below(tol);",
    "pm.expect(Math.abs(somme(j.recettes.parMode) - n(c.recettes))).to.be.below(tol);",
    "pm.expect(Math.abs(somme(j.recettes.parNature) - n(c.recettes))).to.be.below(tol);",
    "pm.expect(Math.abs(somme(j.depenses.parCategorie) - n(c.depenses))).to.be.below(tol);",
    "pm.expect(Math.abs(somme(j.depenses.parMode) - n(c.depenses))).to.be.below(tol);",
    "var usd = j.parDevise.filter(function (d) { return d.devise === 'USD'; })[0];",
    "pm.expect(Math.abs(sommeUsd(j.recettes.parMode) - n(usd.recettes))).to.be.below(tol);",
    "pm.expect(Math.abs(sommeUsd(j.depenses.parMode) - n(usd.depenses))).to.be.below(tol);",
    "if (j.evolution.length > 0) {",
    "  var r = j.evolution.reduce(function (s, e) { return s + n(e.recettes.equivalentUsd); }, 0);",
    "  var d = j.evolution.reduce(function (s, e) { return s + n(e.depenses.equivalentUsd); }, 0);",
    "  pm.expect(Math.abs(r - n(c.recettes))).to.be.below(tol);",
    "  pm.expect(Math.abs(d - n(c.depenses))).to.be.below(tol);",
    "}"
) -join ' '
$xlsx = "pm.expect(pm.response.headers.get('Content-Type')).to.include('spreadsheetml'); pm.expect(pm.response.text().slice(0, 2)).to.eql('PK'); pm.expect(pm.response.size().body).to.be.above(5000);"

# ---------- A. PREPARATION : un etudiant, un paiement de 50 USD, une depense de 77,77 USD validee ----------
$lot += Req 'A. Preparation' '01 - Connexion sgac.demo' POST '/api/v1/auth/connexion' -SansAuth `
    -Avant @(
        "var s = String(Date.now()).slice(-8);",
        "pm.environment.set('suffixe', s);",
        "pm.environment.set('telCand', '+2439' + s);",
        "var kin = new Date(Date.now() + 3600000).toISOString();",
        "pm.environment.set('aujourdhui', kin.slice(0, 10));",
        "pm.environment.set('moisCourant', kin.slice(0, 7));",
        "pm.environment.set('anneeCourante', kin.slice(0, 4));"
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
        nom = 'Rapport{{suffixe}}'; postnom = 'Postman'; prenom = 'B6e'; sexe = 'F'; dateNaissance = '2005-04-20'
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

$lot += Req 'A. Preparation' '08 - Guichet : identifiant du frais dinscription' GET '/api/v1/paiements/guichet?matricule={{matricule}}' `
    -Tests @(
        (T-Statut 200),
        "if (j) { pm.environment.set('fraisInscId', j.frais.filter(function (x) { return x.categorie === 'INSCRIPTION'; })[0].fraisId); }"
    )

$lot += Req 'A. Preparation' '09 - Inscription : 50 USD en especes' POST '/api/v1/paiements' `
    -Entetes (Cle 'rp1') -Corps @{ matricule = '{{matricule}}'; fraisId = '{{fraisInscId}}'; montant = 50; devise = 'USD'; mode = 'ESPECES' } `
    -Tests @( (T-Statut 201), (T-Verif 'Validee' "pm.expect(j.statut).to.eql('VALIDE');") )

$lot += Req 'A. Preparation' '10 - Categories de depenses' GET '/api/v1/depenses/categories' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('catFournituresId', String(j.filter(function (c) { return c.libelle === 'Fournitures'; })[0].id)); }" )

$lot += Req 'A. Preparation' '11 - Depense de 77.77 USD' POST '/api/v1/depenses' `
    -Entetes (Cle 'rp2') `
    -Corps @{ categorieId = '{{catFournituresId}}'; libelle = 'Fournitures du rapport'; beneficiaire = 'Papeterie Rapport'; montant = 77.77; devise = 'USD'; mode = 'ESPECES'; reference = 'RAP-{{suffixe}}' } `
    -Tests @( (T-Statut 201), (T-Garder 'depenseId' 'j.id') )

$lot += Connexion 'A. Preparation' 'dg' 'dg.demo' '12'

$lot += Req 'A. Preparation' '13 - Identifiant de lInstitut DEMO-LOCAL' GET '/api/v1/instituts?q=DEMO-LOCAL' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('institutDemoId', String(j.donnees[0].id)); }" )

$lot += Req 'A. Preparation' '14 - Le DG valide la depense' POST '/api/v1/depenses/{{depenseId}}/valider' `
    -Entetes $hDemo -Tests @( (T-Statut 200), (T-Verif 'Validee' "pm.expect(j.statut).to.eql('VALIDEE');") )

# ---------- B. RAPPORT JOURNALIER ----------
$lot += Req 'B. Rapport journalier' '15 - Le rapport du jour' GET '/api/v1/rapports/journalier?date={{aujourdhui}}' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Periode : une journee' "pm.expect(j.periode.type).to.eql('JOURNALIER'); pm.expect(j.periode.du).to.eql(pm.environment.get('aujourdhui')); pm.expect(j.periode.au).to.eql(pm.environment.get('aujourdhui'));"),
        (T-Verif 'Pas devolution pour un seul jour' "pm.expect(j.evolution.length).to.eql(0);"),
        (T-Verif 'Les analyses retombent sur le total consolide' $invariants),
        (T-Verif 'Recettes en USD : au moins les 50.00 du paiement' "var u = j.parDevise.filter(function (d) { return d.devise === 'USD'; })[0]; pm.expect(Number(u.recettes)).to.be.at.least(50);"),
        (T-Verif 'Depenses en USD : au moins les 77.77 de la depense' "var u = j.parDevise.filter(function (d) { return d.devise === 'USD'; })[0]; pm.expect(Number(u.depenses)).to.be.at.least(77.77);"),
        (T-Verif 'Depenses : Fournitures, au moins 77.77' "var f = j.depenses.parCategorie.filter(function (x) { return x.libelle === 'Fournitures'; })[0]; pm.expect(Number(f.enUsd)).to.be.at.least(77.77);"),
        (T-Verif 'Recettes : la classe L1, au moins 50' "var l = j.recettes.parClasse.filter(function (x) { return x.libelle.indexOf('L1') === 0; })[0]; pm.expect(Number(l.equivalentUsd)).to.be.at.least(50);"),
        (T-Verif 'Recettes : les especes, au moins 50' "var e = j.recettes.parMode.filter(function (x) { return x.libelle === 'Espèces'; })[0]; pm.expect(Number(e.enUsd)).to.be.at.least(50);"),
        (T-Verif 'Hors resultat et avertissements presents' "pm.expect(j.horsResultat.ouvertures.length).to.eql(2); pm.expect(j.operationsSansTaux).to.be.a('number'); pm.expect(j.institut.nom).to.be.a('string');"),
        "if (j) { pm.environment.set('opsLocal', String(j.operations)); }"
    )

$lot += Req 'B. Rapport journalier' '16 - Sans date : aujourdhui' GET '/api/v1/rapports/journalier' `
    -Entetes $hDemo -Tests @( (T-Statut 200), (T-Verif 'Aujourdhui' "pm.expect(j.periode.du).to.eql(pm.environment.get('aujourdhui'));") )

$lot += Req 'B. Rapport journalier' '17 - Un jour sans operation : tout a zero' GET '/api/v1/rapports/journalier?date=2020-01-01' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Aucune operation, resultat nul' "pm.expect(j.operations).to.eql(0); pm.expect(j.consolide.resultat).to.eql('0.00'); pm.expect(j.recettes.parMode.length).to.eql(0);")
    )

$lot += Req 'B. Rapport journalier' '18 - Date invalide = 400' GET '/api/v1/rapports/journalier?date=hier' -Entetes $hDemo -Tests @( (T-Statut 400) )

# ---------- C. RAPPORT MENSUEL ----------
$lot += Req 'C. Rapport mensuel' '19 - Le rapport du mois : un point par jour' GET '/api/v1/rapports/mensuel?mois={{moisCourant}}' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Periode : un mois complet' "pm.expect(j.periode.type).to.eql('MENSUEL'); pm.expect(j.periode.du.slice(8)).to.eql('01');"),
        (T-Verif 'Un point par jour du mois' "var jours = Number(j.periode.au.slice(8)); pm.expect(j.evolution.length).to.eql(jours); pm.expect(j.evolution[0].cle).to.eql(j.periode.du);"),
        (T-Verif 'Les analyses et levolution retombent sur le total consolide' $invariants),
        (T-Verif 'Au moins le paiement et la depense du jour' "pm.expect(Number(j.consolide.recettes)).to.be.at.least(50); pm.expect(Number(j.consolide.depenses)).to.be.at.least(77.77);"),
        (T-Verif 'Le jour de lessai figure dans levolution' "var e = j.evolution.filter(function (x) { return x.cle === pm.environment.get('aujourdhui'); })[0]; pm.expect(Number(e.recettes.equivalentUsd)).to.be.at.least(50);")
    )

$lot += Req 'C. Rapport mensuel' '20 - Sans mois = 400' GET '/api/v1/rapports/mensuel' -Entetes $hDemo -Tests @( (T-Statut 400) )
$lot += Req 'C. Rapport mensuel' '21 - Mois 13 = 400' GET '/api/v1/rapports/mensuel?mois=2026-13' -Entetes $hDemo -Tests @( (T-Statut 400) )
$lot += Req 'C. Rapport mensuel' '22 - Mauvais format = 400' GET '/api/v1/rapports/mensuel?mois=12-2026' -Entetes $hDemo -Tests @( (T-Statut 400) )

$lot += Req 'C. Rapport mensuel' '23 - Un mois ancien : 31 jours a zero' GET '/api/v1/rapports/mensuel?mois=2020-01' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif '31 jours, resultat nul' "pm.expect(j.evolution.length).to.eql(31); pm.expect(j.consolide.resultat).to.eql('0.00');") )

# ---------- D. RAPPORT ANNUEL ----------
$lot += Req 'D. Rapport annuel' '24 - Lannee scolaire active (par defaut) : un point par mois' GET '/api/v1/rapports/annuel' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Annee scolaire, avec son identifiant' "pm.expect(j.periode.type).to.eql('ANNUEL'); pm.expect(j.periode.libelle).to.include('Année scolaire'); pm.expect(j.periode.anneeScolaire.id).to.be.a('number');"),
        (T-Verif 'Un point par mois' "pm.expect(j.evolution.length).to.be.at.least(9); pm.expect(j.evolution[0].cle).to.match(/^20[0-9]{2}-[0-9]{2}/);"),
        (T-Verif 'Les analyses et levolution retombent sur le total consolide' $invariants),
        (T-Verif 'Au moins le paiement et la depense du jour' "pm.expect(Number(j.consolide.recettes)).to.be.at.least(50); pm.expect(Number(j.consolide.depenses)).to.be.at.least(77.77);"),
        "if (j) { pm.environment.set('anneeScolaireId', String(j.periode.anneeScolaire.id)); pm.environment.set('recettesAnnee', j.consolide.recettes); }"
    )

$lot += Req 'D. Rapport annuel' '25 - La meme annee scolaire par son identifiant' GET '/api/v1/rapports/annuel?anneeScolaireId={{anneeScolaireId}}' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Meme total' "pm.expect(j.consolide.recettes).to.eql(pm.environment.get('recettesAnnee'));") )

$lot += Req 'D. Rapport annuel' '26 - Lannee civile : 12 points' GET '/api/v1/rapports/annuel?annee={{anneeCourante}}' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Annee civile, 12 mois, du 1er janvier au 31 decembre' "pm.expect(j.periode.libelle).to.include('Année civile'); pm.expect(j.evolution.length).to.eql(12); pm.expect(j.periode.du.slice(5)).to.eql('01-01'); pm.expect(j.periode.au.slice(5)).to.eql('12-31');"),
        (T-Verif 'Les analyses et levolution retombent sur le total consolide' $invariants),
        (T-Verif 'Au moins le paiement du jour' "pm.expect(Number(j.consolide.recettes)).to.be.at.least(50);")
    )

$lot += Req 'D. Rapport annuel' '27 - Annee civile ET scolaire en meme temps = 400' GET '/api/v1/rapports/annuel?annee=2026&anneeScolaireId=1' -Entetes $hDemo -Tests @( (T-Statut 400) )
$lot += Req 'D. Rapport annuel' '28 - Annee scolaire inconnue = 404' GET '/api/v1/rapports/annuel?anneeScolaireId=999999' -Entetes $hDemo -Tests @( (T-Statut 404) )
$lot += Req 'D. Rapport annuel' '29 - Annee civile hors limites = 400' GET '/api/v1/rapports/annuel?annee=1999' -Entetes $hDemo -Tests @( (T-Statut 400) )

# ---------- E. EXPORT EXCEL ----------
$lot += Req 'E. Export Excel' '30 - Excel journalier' GET '/api/v1/rapports/journalier/excel?date={{aujourdhui}}' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Un vrai fichier Excel (archive PK), de taille plausible' $xlsx),
        (T-Verif 'Nom de fichier, jamais en cache' "pm.expect(pm.response.headers.get('Content-Disposition')).to.include('attachment'); pm.expect(pm.response.headers.get('Content-Disposition')).to.include('rapport-journalier-' + pm.environment.get('aujourdhui') + '.xlsx'); pm.expect(pm.response.headers.get('Cache-Control')).to.include('no-store');")
    )

$lot += Req 'E. Export Excel' '31 - Excel mensuel' GET '/api/v1/rapports/mensuel/excel?mois={{moisCourant}}' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Un vrai fichier Excel' $xlsx), (T-Verif 'Nom de fichier' "pm.expect(pm.response.headers.get('Content-Disposition')).to.include('rapport-mensuel-' + pm.environment.get('moisCourant'));") )

$lot += Req 'E. Export Excel' '32 - Excel annuel (annee scolaire)' GET '/api/v1/rapports/annuel/excel' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Un vrai fichier Excel' $xlsx), (T-Verif 'Nom de fichier' "pm.expect(pm.response.headers.get('Content-Disposition')).to.include('rapport-annuel-20');") )

$lot += Req 'E. Export Excel' '33 - Excel annuel (annee civile)' GET '/api/v1/rapports/annuel/excel?annee={{anneeCourante}}' `
    -Entetes $hDemo -Tests @( (T-Statut 200), (T-Verif 'Un vrai fichier Excel' $xlsx) )

$lot += Req 'E. Export Excel' '34 - Excel mensuel sans mois = 400' GET '/api/v1/rapports/mensuel/excel' -Entetes $hDemo -Tests @( (T-Statut 400) )

# ---------- F. ROLES ----------
$lot += Req 'F. Roles' '35 - Le Budget ne voit PAS les rapports = 403' GET '/api/v1/rapports/journalier' `
    -Avant (Restaurer 'budget') -Tests @( (T-Statut 403) )
$lot += Req 'F. Roles' '36 - Le Budget ne telecharge PAS lexcel = 403' GET '/api/v1/rapports/mensuel/excel?mois={{moisCourant}}' -Tests @( (T-Statut 403) )

$lot += Req 'F. Roles' '37 - Le SGAC voit le rapport mensuel' GET '/api/v1/rapports/mensuel?mois={{moisCourant}}' `
    -Avant (Restaurer 'sgac') -Tests @( (T-Statut 200), (T-Verif 'Un point par jour' "pm.expect(j.evolution.length).to.be.at.least(28);") )
$lot += Req 'F. Roles' '38 - Le SGAC telecharge lexcel' GET '/api/v1/rapports/annuel/excel' `
    -Tests @( (T-Statut 200), (T-Verif 'Un vrai fichier Excel' $xlsx) )
$lot += Req 'F. Roles' '39 - SANS jeton = 401' GET '/api/v1/rapports/journalier' -SansAuth -Tests @( (T-Statut 401) )

# ---------- G. ISOLATION ----------
$lot += Connexion 'G. Isolation' 'demob' 'sgac.demob' '40'

$lot += Req 'G. Isolation' '41 - Le rapport de DEMO-B ne contient pas les operations de DEMO-LOCAL' GET '/api/v1/rapports/journalier?date={{aujourdhui}}' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Moins doperations que DEMO-LOCAL' "pm.expect(j.operations).to.be.below(Number(pm.environment.get('opsLocal'))); pm.expect(Number(j.consolide.recettes)).to.be.below(50);")
    )

Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B6e-3 (rapports journalier, mensuel, annuel et export Excel)' -Requetes $lot -Sortie 'postman/B6e3-Rapports.postman_collection.json'