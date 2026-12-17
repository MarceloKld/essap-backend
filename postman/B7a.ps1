. "$PSScriptRoot\generer.ps1"
$mdp = 'Essap@Dev2026'
$hDemo = @{ 'X-Institut-Id' = '{{institutDemoId}}' }
$lot = @()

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
$lot += Req 'A. Preparation' '01 - Connexion budget.demo' POST '/api/v1/auth/connexion' -SansAuth `
    -Avant @( "pm.environment.set('suffixe', String(Date.now()).slice(-8));" ) `
    -Corps @{ identifiant = 'budget.demo'; motDePasse = $mdp } `
    -Tests @(
        (T-Statut 200),
        "if (j) { pm.environment.set('budgetToken', j.jetonAcces); pm.environment.set('budgetExpire', String(Date.now() + j.expireDansSecondes * 1000)); }"
    )
$lot += Connexion 'A. Preparation' 'sgac' 'sgac.demo' '02'
$lot += Connexion 'A. Preparation' 'dg' 'dg.demo' '03'

$lot += Req 'A. Preparation' '04 - Identifiant de lInstitut DEMO-LOCAL' GET '/api/v1/instituts?q=DEMO-LOCAL' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('institutDemoId', String(j.donnees[0].id)); }" )

# ---------- B. LA LISTE DES DEBITEURS (SGAC) : L'ANNEE ET LA CLASSE SONT OBLIGATOIRES ----------
$l25 = '/api/v1/dettes?anneeId={{annee2025Id}}&classeCode=L1&q=DM2509'

$lot += Req 'B. Liste des debiteurs' '05 - Les annees : identifiants de 2025-2026 et de lannee active' GET '/api/v1/dettes/resume' `
    -Avant (Restaurer 'sgac') `
    -Tests @(
        (T-Statut 200),
        "if (j) { var a = j.annees.filter(function (x) { return x.annee === '2025-2026'; })[0]; pm.environment.set('annee2025Id', String(a.anneeId)); var b = j.annees.filter(function (x) { return x.estActive; })[0]; pm.environment.set('anneeActiveId', String(b.anneeId)); }"
    )

$lot += Req 'B. Liste des debiteurs' '06 - 2025-2026, classe L1 : les deux debiteurs, du plus endette au moins endette' GET $l25 `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Deux debiteurs, DM250902 (le plus endette) en premier' "var d = j.donnees; pm.expect(j.pagination.total).to.eql(2); pm.expect(d[0].matricule).to.eql('DM250902'); pm.expect(d[1].matricule).to.eql('DM250901'); ['etudiantId', 'matricule', 'nom', 'resteUsd', 'resteFc', 'resteEquivalentUsd', 'retardUsd', 'enRetard', 'annees'].forEach(function (k) { pm.expect(d[0]).to.have.property(k); });"),
        (T-Verif 'Une seule annee et une seule classe : chaque dette les precise' "pm.expect(j.annees).to.eql(['2025-2026']); pm.expect(j.donnees.every(function (r) { return r.annees.length === 1 && r.annees[0].annee === '2025-2026' && r.annees[0].classe === 'L1'; })).to.eql(true);"),
        (T-Verif 'DM250902 : 350.00 dus dont 300.00 en retard' "var a = j.donnees[0].annees[0]; pm.expect(a.resteUsd).to.eql('350.00'); pm.expect(a.retardUsd).to.eql('300.00'); pm.expect(j.donnees[0].resteUsd).to.eql('350.00');"),
        (T-Verif 'DM250901 (repris) : tout est en retard' "var d1 = j.donnees[1]; pm.expect(Number(d1.resteUsd)).to.be.at.most(300); pm.expect(Number(d1.resteUsd)).to.be.above(0); pm.expect(d1.retardUsd).to.eql(d1.resteUsd); pm.expect(d1.enRetard).to.eql(true);"),
        (T-Verif 'Les totaux couvrent la selection' "var s = j.donnees.reduce(function (x, r) { return x + Number(r.resteUsd); }, 0); pm.expect(Math.abs(s - Number(j.totaux.resteUsd))).to.be.below(0.011); pm.expect(j.totaux.debiteurs).to.eql(2); pm.expect(j.fcNonConverti).to.be.a('boolean');"),
        "if (j) { pm.environment.set('dette2Id', j.donnees[0].etudiantId); pm.environment.set('dette1Id', j.donnees[1].etudiantId); }"
    )

$lot += Req 'B. Liste des debiteurs' '07 - En retard : les deux' GET ($l25 + '&enRetard=true') -Tests @( (T-Statut 200), (T-Verif 'Deux' "pm.expect(j.pagination.total).to.eql(2);") )
$lot += Req 'B. Liste des debiteurs' '08 - Pas en retard : aucun' GET ($l25 + '&enRetard=false') -Tests @( (T-Statut 200), (T-Verif 'Aucun' "pm.expect(j.pagination.total).to.eql(0); pm.expect(j.totaux.debiteurs).to.eql(0);") )
$lot += Req 'B. Liste des debiteurs' '09 - Minimum 320 USD : seulement DM250902' GET ($l25 + '&minimum=320') `
    -Tests @( (T-Statut 200), (T-Verif 'Un seul' "pm.expect(j.pagination.total).to.eql(1); pm.expect(j.donnees[0].matricule).to.eql('DM250902');") )
$lot += Req 'B. Liste des debiteurs' '10 - Minimum 100000 USD : personne' GET ($l25 + '&minimum=100000') -Tests @( (T-Statut 200), (T-Verif 'Aucun' "pm.expect(j.pagination.total).to.eql(0);") )

$lot += Req 'B. Liste des debiteurs' '11 - 2025-2026, classe L2 : personne (ils etaient en L1)' GET '/api/v1/dettes?anneeId={{annee2025Id}}&classeCode=L2&q=DM2509' `
    -Tests @( (T-Statut 200), (T-Verif 'Aucun' "pm.expect(j.pagination.total).to.eql(0);") )

$lot += Req 'B. Liste des debiteurs' '12 - Lannee active, classe L2 : DM250902, reinscrit malgre sa dette' GET '/api/v1/dettes?anneeId={{anneeActiveId}}&classeCode=L2&q=DM250902' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Un debiteur, une seule annee (celle de la liste), classe L2, au moins 380 USD' "pm.expect(j.pagination.total).to.eql(1); var a = j.donnees[0].annees; pm.expect(a.length).to.eql(1); pm.expect(a[0].annee).to.not.eql('2025-2026'); pm.expect(a[0].classe).to.eql('L2'); pm.expect(Number(a[0].resteUsd)).to.be.at.least(380);")
    )

$lot += Req 'B. Liste des debiteurs' '13 - Pagination : une ligne par page, total 2' GET ($l25 + '&limite=1') `
    -Tests @( (T-Statut 200), (T-Verif 'Une ligne, mais les totaux couvrent les deux' "pm.expect(j.donnees.length).to.eql(1); pm.expect(j.pagination.total).to.eql(2); pm.expect(j.totaux.debiteurs).to.eql(2);") )

$lot += Req 'B. Liste des debiteurs' '14 - Tri par nom : DM250901 (Abondji) dabord' GET ($l25 + '&tri=nom') `
    -Tests @( (T-Statut 200), (T-Verif 'Ordre alphabetique' "pm.expect(j.donnees[0].matricule).to.eql('DM250901'); pm.expect(j.donnees[1].matricule).to.eql('DM250902');") )

$lot += Req 'B. Liste des debiteurs' '15 - Tri inconnu = 400' GET ($l25 + '&tri=xyz') -Tests @( (T-Statut 400) )
$lot += Req 'B. Liste des debiteurs' '16 - SANS annee = 400' GET '/api/v1/dettes?classeCode=L1' -Tests @( (T-Statut 400) )
$lot += Req 'B. Liste des debiteurs' '17 - SANS classe = 400' GET '/api/v1/dettes?anneeId={{annee2025Id}}' -Tests @( (T-Statut 400) )
$lot += Req 'B. Liste des debiteurs' '17b - Annee inconnue = 404' GET '/api/v1/dettes?anneeId=999999&classeCode=L1' -Tests @( (T-Statut 404) )
$lot += Req 'B. Liste des debiteurs' '17c - Classe inconnue = 400' GET '/api/v1/dettes?anneeId={{annee2025Id}}&classeCode=Z9' -Tests @( (T-Statut 400) )
$lot += Req 'B. Liste des debiteurs' '17d - Minimum negatif = 400' GET ($l25 + '&minimum=-5') -Tests @( (T-Statut 400) )
# ---------- C. LE BADGE DU DG ----------
$lot += Req 'C. Resume' '18 - Le resume : par annee et cumul des annees precedentes' GET '/api/v1/dettes/resume' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Lannee 2025-2026 : au moins les deux debiteurs de test, cloturee' "var a = j.annees.filter(function (x) { return x.annee === '2025-2026'; })[0]; pm.expect(a.estCloturee).to.eql(true); pm.expect(a.etudiantsAvecDette).to.be.at.least(2); pm.expect(Number(a.resteUsd)).to.be.at.least(350); pm.expect(a.etudiantsEnRetard).to.be.at.least(2);"),
        (T-Verif 'Cumul des annees precedentes et total coherents' "pm.expect(j.anterieures.etudiantsAvecDette).to.be.at.least(2); pm.expect(j.total.etudiantsAvecDette).to.be.at.least(j.anterieures.etudiantsAvecDette); pm.expect(Number(j.total.resteUsd)).to.be.at.least(Number(j.anterieures.resteUsd)); pm.expect(j.fcNonConverti).to.be.a('boolean');")
    )

# ---------- D. DETAIL ET PARCOURS ----------
$lot += Req 'D. Detail et parcours' '19 - La dette de DM250902, annee par annee' GET '/api/v1/dettes/etudiant/{{dette2Id}}' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Deux annees, la premiere clôturee : 350 USD dont 300 en retard' "var a = j.annees; pm.expect(a.length).to.eql(2); pm.expect(a[0].annee).to.eql('2025-2026'); pm.expect(a[0].estCloturee).to.eql(true); pm.expect(a[0].reste.usd).to.eql('350.00'); pm.expect(a[0].retard.usd).to.eql('300.00'); pm.expect(a[1].estActive).to.eql(true); pm.expect(a[1].classe.code).to.eql('L2');"),
        (T-Verif 'Minerval L1 : 3 tranches toutes en retard ; inscription : 50 sans retard (pas de date)' "var f = j.annees[0].frais; var m = f.filter(function (x) { return x.libelle === 'Minerval L1'; })[0]; pm.expect(m.reste).to.eql('300.00'); pm.expect(m.retard).to.eql('300.00'); pm.expect(m.lignes.length).to.eql(3); pm.expect(m.lignes.every(function (l) { return l.etat === 'EN_RETARD'; })).to.eql(true); var i = f.filter(function (x) { return x.libelle.indexOf('nscription') >= 0; })[0]; pm.expect(i.reste).to.eql('50.00'); pm.expect(i.retard).to.eql('0.00');"),
        (T-Verif 'Total : au moins 730 USD' "pm.expect(Number(j.total.reste.usd)).to.be.at.least(730);")
    )

$lot += Req 'D. Detail et parcours' '20 - La dette de DM250901 : repris, donc aucun frais dentree' GET '/api/v1/dettes/etudiant/{{dette1Id}}' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Une annee, type IMPORTE, le seul frais est le minerval' "pm.expect(j.annees.length).to.eql(1); pm.expect(j.annees[0].type).to.eql('IMPORTE'); pm.expect(j.annees[0].frais.length).to.eql(1); pm.expect(j.annees[0].frais[0].libelle).to.eql('Minerval L1');")
    )

$lot += Req 'D. Detail et parcours' '21 - Le parcours de DM250902 : decision, classe, finances' GET '/api/v1/parcours/{{dette2Id}}' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Etudiant et resume' "pm.expect(j.etudiant.matricule).to.eql('DM250902'); pm.expect(j.resume.anneesSuivies).to.eql(2); pm.expect(j.resume.derniereClasse).to.eql('L2'); pm.expect(j.resume.redoublements).to.eql(0); pm.expect(Number(j.resume.detteTotale.usd)).to.be.at.least(730); pm.expect(j.etudiant).to.have.property('photoMiniatureUrl');"),
        (T-Verif '2025-2026 : L1, inscription, clôturee, 350 USD restent dus' "var a = j.annees[0]; pm.expect(a.annee).to.eql('2025-2026'); pm.expect(a.classe.code).to.eql('L1'); pm.expect(a.type).to.eql('INSCRIPTION'); pm.expect(a.estCloturee).to.eql(true); pm.expect(a.annulee).to.eql(false); var u = a.finances.parDevise.filter(function (d) { return d.devise === 'USD'; })[0]; pm.expect(u.du).to.eql('350.00'); pm.expect(u.paye).to.eql('0.00'); pm.expect(u.reste).to.eql('350.00');"),
        (T-Verif '2026-2027 : L2, reinscription avec decision PASSAGE, annee active' "var b = j.annees[1]; pm.expect(b.classe.code).to.eql('L2'); pm.expect(b.type).to.eql('REINSCRIPTION'); pm.expect(b.decision).to.eql('PASSAGE'); pm.expect(b.estActive).to.eql(true);")
    )

$lot += Req 'D. Detail et parcours' '22 - Le parcours de DM250901 : une annee, repris' GET '/api/v1/parcours/{{dette1Id}}' `
    -Tests @( (T-Statut 200), (T-Verif 'Une annee, IMPORTE' "pm.expect(j.annees.length).to.eql(1); pm.expect(j.annees[0].type).to.eql('IMPORTE'); pm.expect(j.resume.derniereClasse).to.eql('L1');") )

$lot += Req 'D. Detail et parcours' '23 - Parcours dun etudiant inconnu = 404' GET '/api/v1/parcours/00000000-0000-4000-8000-000000000000' -Tests @( (T-Statut 404) )
$lot += Req 'D. Detail et parcours' '24 - Identifiant mal forme = 400' GET '/api/v1/parcours/pas-un-uuid' -Tests @( (T-Statut 400) )

# ---------- E. LE BUDGET : VOIR LA DETTE ET ENCAISSER UNE ANNEE CLOTUREE ----------
$lot += Req 'E. Le Budget encaisse une dette ancienne' '25 - Le Budget voit les annees ou DM250902 doit de largent' GET '/api/v1/dettes/guichet?matricule=DM250902' `
    -Avant (Restaurer 'budget') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'A des dettes, 2025-2026 : 350.00, cloturee, avec son identifiant' "pm.expect(j.aDesDettes).to.eql(true); pm.expect(j.etudiant.matricule).to.eql('DM250902'); var a = j.annees.filter(function (x) { return x.annee === '2025-2026'; })[0]; pm.expect(a.resteUsd).to.eql('350.00'); pm.expect(a.anneeId).to.be.a('number'); pm.expect(a.estCloturee).to.eql(true);")
    )

$lot += Req 'E. Le Budget encaisse une dette ancienne' '26 - Pour DM250901 : une seule annee, la cloturee' GET '/api/v1/dettes/guichet?matricule=DM250901' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Une annee' "pm.expect(j.annees.length).to.eql(1); pm.expect(j.annees[0].annee).to.eql('2025-2026');"),
        "if (j) { pm.environment.set('annee2025Id', String(j.annees[0].anneeId)); }"
    )

$lot += Req 'E. Le Budget encaisse une dette ancienne' '27 - Matricule inconnu = 404' GET '/api/v1/dettes/guichet?matricule=ZZ999999' -Tests @( (T-Statut 404) )

$lot += Req 'E. Le Budget encaisse une dette ancienne' '28 - Le guichet de paiement, sans annee : DM250901 nest pas inscrit cette annee = 404' GET '/api/v1/paiements/guichet?matricule=DM250901' `
    -Tests @( (T-Statut 404) )

$lot += Req 'E. Le Budget encaisse une dette ancienne' '29 - Le guichet de paiement pour LANNEE PASSEE' GET '/api/v1/paiements/guichet?matricule=DM250901&anneeId={{annee2025Id}}' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Annee 2025-2026, repris donc inscription validee, minerval en retard' "var m = j.frais.filter(function (f) { return f.libelle === 'Minerval L1'; })[0]; pm.expect(j.annee).to.eql('2025-2026'); pm.expect(j.inscriptionValidee).to.eql(true); pm.expect(m.etat).to.eql('EN_RETARD'); pm.expect(Number(m.reste)).to.be.above(1);"),
        "if (j) { var m = j.frais.filter(function (f) { return f.libelle === 'Minerval L1'; })[0]; pm.environment.set('fraisAncienId', m.fraisId); pm.environment.set('resteAvant', m.reste); }"
    )

$lot += Req 'E. Le Budget encaisse une dette ancienne' '30 - Payer 1 USD sur une ANNEE CLOTUREE : accepte' POST '/api/v1/paiements' `
    -Entetes (Cle 'da1') -Corps @{ matricule = 'DM250901'; fraisId = '{{fraisAncienId}}'; montant = 1; devise = 'USD'; mode = 'ESPECES' } `
    -Tests @(
        (T-Statut 201),
        (T-Verif 'Valide, 1.00 USD credite sur ce frais' "pm.expect(j.statut).to.eql('VALIDE'); pm.expect(j.montantFrais).to.eql('1.00'); pm.expect(j.frais.libelle).to.eql('Minerval L1');"),
        (T-Garder 'paiementAncienId' 'j.id')
    )

$lot += Req 'E. Le Budget encaisse une dette ancienne' '31 - Le reste a baisse de 1.00 exactement' GET '/api/v1/paiements/guichet?matricule=DM250901&anneeId={{annee2025Id}}' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Reste avant - 1' "var m = j.frais.filter(function (f) { return f.libelle === 'Minerval L1'; })[0]; pm.expect(m.reste).to.eql((Number(pm.environment.get('resteAvant')) - 1).toFixed(2));"),
        "if (j) { var m = j.frais.filter(function (f) { return f.libelle === 'Minerval L1'; })[0]; pm.environment.set('resteApres', m.reste); }"
    )

$lot += Req 'E. Le Budget encaisse une dette ancienne' '32 - Son recu porte lannee 2025-2026' GET '/api/v1/recus/mes-recus-du-jour?paiementId={{paiementAncienId}}' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Un recu pour lannee passee' "pm.expect(j.recus.length).to.eql(1); pm.expect(j.recus[0].contenu.annee).to.eql('2025-2026'); pm.expect(j.recus[0].contenu.frais.libelle).to.eql('Minerval L1'); pm.expect(j.recus[0].contenu.situation.resteFrais).to.eql(pm.environment.get('resteApres'));")
    )

$lot += Req 'E. Le Budget encaisse une dette ancienne' '33 - La fiche de dette (SGAC) montre le meme reste' GET '/api/v1/dettes/etudiant/{{dette1Id}}' `
    -Avant (Restaurer 'sgac') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Meme reste que le guichet' "var m = j.annees[0].frais.filter(function (f) { return f.libelle === 'Minerval L1'; })[0]; pm.expect(m.reste).to.eql(pm.environment.get('resteApres')); pm.expect(m.paye).to.not.eql('0.00');")
    )

# ---------- F. ROLES ----------
$lot += Req 'F. Roles' '34 - Le Budget ne voit PAS la liste des debiteurs = 403' GET '/api/v1/dettes' -Avant (Restaurer 'budget') -Tests @( (T-Statut 403) )
$lot += Req 'F. Roles' '35 - Le Budget ne voit PAS le resume = 403' GET '/api/v1/dettes/resume' -Tests @( (T-Statut 403) )
$lot += Req 'F. Roles' '36 - Le Budget ne voit PAS la fiche de dette = 403' GET '/api/v1/dettes/etudiant/{{dette1Id}}' -Tests @( (T-Statut 403) )
$lot += Req 'F. Roles' '37 - Le Budget ne voit PAS le parcours = 403' GET '/api/v1/parcours/{{dette1Id}}' -Tests @( (T-Statut 403) )

$lot += Req 'F. Roles' '38 - Le DG voit la liste (en choisissant linstitut)' GET '/api/v1/dettes?anneeId={{annee2025Id}}&classeCode=L1&q=DM2509' `
    -Avant (Restaurer 'dg') -Entetes $hDemo -Tests @( (T-Statut 200), (T-Verif 'Deux' "pm.expect(j.pagination.total).to.eql(2);") )
$lot += Req 'F. Roles' '39 - Le DG voit le resume' GET '/api/v1/dettes/resume' -Entetes $hDemo -Tests @( (T-Statut 200) )
$lot += Req 'F. Roles' '40 - Le DG voit le parcours' GET '/api/v1/parcours/{{dette2Id}}' -Entetes $hDemo -Tests @( (T-Statut 200) )
$lot += Req 'F. Roles' '41 - SANS jeton = 401' GET '/api/v1/dettes' -SansAuth -Tests @( (T-Statut 401) )

# ---------- G. ISOLATION ----------
$lot += Connexion 'G. Isolation' 'demob' 'sgac.demob' '42'

$lot += Req 'G. Isolation' '43 - Lannee de DEMO-LOCAL nest pas visible depuis un autre institut = 404' GET '/api/v1/dettes?anneeId={{annee2025Id}}&classeCode=L1&q=DM2509' `
    -Tests @( (T-Statut 404) )
$lot += Req 'G. Isolation' '44 - Parcours dun autre institut = 404' GET '/api/v1/parcours/{{dette2Id}}' -Tests @( (T-Statut 404) )
$lot += Req 'G. Isolation' '45 - Fiche de dette dun autre institut = 404' GET '/api/v1/dettes/etudiant/{{dette2Id}}' -Tests @( (T-Statut 404) )
$lot += Req 'G. Isolation' '46 - Guichet de dette dun autre institut = 404' GET '/api/v1/dettes/guichet?matricule=DM250902' -Tests @( (T-Statut 404) )

Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B7a (parcours et dettes)' -Requetes $lot -Sortie 'postman/B7a-Dettes.postman_collection.json'