. "$PSScriptRoot\generer.ps1"
$mdp = 'Essap@Dev2026'
$lot = @()
$pdfOk = "pm.expect(pm.response.headers.get('Content-Type')).to.include('application/pdf'); pm.expect(pm.response.text().slice(0, 4)).to.eql('%PDF');"

function Connexion($dossier, $role, $identifiant, $numero) {
    Req $dossier ("{0} - Connexion {1}" -f $numero, $identifiant) POST '/api/v1/auth/connexion' -SansAuth `
        -Corps @{ identifiant = $identifiant; motDePasse = $mdp } `
        -Tests @(
            (T-Statut 200),
            "if (j) { pm.environment.set('${role}Token', j.jetonAcces); pm.environment.set('${role}Expire', String(Date.now() + j.expireDansSecondes * 1000)); }"
        )
}

# ---------- A. PREPARATION ----------
$lot += Connexion 'A. Preparation' 'sgac' 'sgac.demo' '01'

$lot += Req 'A. Preparation' '02 - Un recu non imprime et un recu annule (crees par la collection B6d)' GET '/api/v1/recus?limite=100' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Un recu non imprime existe (lancez B6d avant)' "var n = j.donnees.filter(function (x) { return !x.impressions.originalImprime && !x.annule; })[0]; pm.expect(n).to.be.an('object');"),
        (T-Verif 'Un recu annule existe (lancez B6d avant)' "var a = j.donnees.filter(function (x) { return x.annule; })[0]; pm.expect(a).to.be.an('object');"),
        "if (j) { var n = j.donnees.filter(function (x) { return !x.impressions.originalImprime && !x.annule; })[0]; var a = j.donnees.filter(function (x) { return x.annule; })[0]; if (n) { pm.environment.set('recuPdfId', n.id); pm.environment.set('numeroPdf', n.numero); } if (a) { pm.environment.set('recuAnnuleId', a.id); } }"
    )

# ---------- B. LES TROIS FORMATS ----------
$lot += Req 'B. Formats' '03 - PDF A4 (premiere impression : ORIGINAL)' POST '/api/v1/recus/{{recuPdfId}}/pdf?format=a4' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Un vrai PDF' $pdfOk),
        (T-Verif 'Nom de fichier = numero du recu, jamais en cache' "pm.expect(pm.response.headers.get('Content-Disposition')).to.include(pm.environment.get('numeroPdf')); pm.expect(pm.response.headers.get('Cache-Control')).to.include('no-store');"),
        (T-Verif 'Taille plausible (logo et texte)' "pm.expect(pm.response.size().body).to.be.above(3000);")
    )

$lot += Req 'B. Formats' '04 - Ticket thermique 58 mm' POST '/api/v1/recus/{{recuPdfId}}/pdf?format=58' `
    -Tests @( (T-Statut 200), (T-Verif 'Un vrai PDF' $pdfOk), (T-Verif 'Taille plausible' "pm.expect(pm.response.size().body).to.be.above(1500);") )

$lot += Req 'B. Formats' '05 - Ticket thermique 80 mm' POST '/api/v1/recus/{{recuPdfId}}/pdf?format=80' `
    -Tests @( (T-Statut 200), (T-Verif 'Un vrai PDF' $pdfOk), (T-Verif 'Taille plausible' "pm.expect(pm.response.size().body).to.be.above(1500);") )

$lot += Req 'B. Formats' '06 - Les 3 PDF ont compte : 1 original et 2 duplicatas' GET '/api/v1/recus/{{recuPdfId}}' `
    -Tests @( (T-Statut 200), (T-Verif 'Original imprime, 2 duplicatas' "pm.expect(j.impressions.originalImprime).to.eql(true); pm.expect(j.impressions.duplicatas).to.eql(2);") )

$lot += Req 'B. Formats' '07 - Sans format : A4 par defaut' POST '/api/v1/recus/{{recuPdfId}}/pdf' `
    -Tests @( (T-Statut 200), (T-Verif 'Un vrai PDF' $pdfOk) )

$lot += Req 'B. Formats' '08 - Format inconnu = 400' POST '/api/v1/recus/{{recuPdfId}}/pdf?format=letter' -Tests @( (T-Statut 400) )

$lot += Req 'B. Formats' '09 - Recu inexistant = 404' POST '/api/v1/recus/00000000-0000-4000-8000-000000000000/pdf' -Tests @( (T-Statut 404) )

# ---------- C. PAIEMENT ANNULE ----------
$lot += Req 'C. Paiement annule' '10 - PDF dun recu annule (filigrane ANNULE)' POST '/api/v1/recus/{{recuAnnuleId}}/pdf?format=a4' `
    -Tests @( (T-Statut 200), (T-Verif 'Un vrai PDF' $pdfOk) )

$lot += Req 'C. Paiement annule' '11 - Il na rien compte' GET '/api/v1/recus/{{recuAnnuleId}}' `
    -Tests @( (T-Statut 200), (T-Verif 'Aucun compteur' "pm.expect(j.annule).to.eql(true); pm.expect(j.impressions.duplicatas).to.eql(0); pm.expect(j.impressions.originalImprime).to.eql(false);") )

# ---------- D. ROLES ET ISOLATION ----------
$lot += Connexion 'D. Roles et isolation' 'budget' 'budget.demo' '12'

$lot += Req 'D. Roles et isolation' '13 - Un de ses recus du jour' GET '/api/v1/recus/mes-recus-du-jour' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Au moins un recu non annule' "var r = j.recus.filter(function (x) { return !x.annule; })[0]; pm.expect(r).to.be.an('object');"),
        "if (j) { var r = j.recus.filter(function (x) { return !x.annule; })[0]; if (r) { pm.environment.set('recuBudgetId', r.id); } }"
    )

$lot += Req 'D. Roles et isolation' '14 - Le Budget imprime son recu en 80 mm' POST '/api/v1/recus/mes-recus-du-jour/{{recuBudgetId}}/pdf?format=80' `
    -Tests @( (T-Statut 200), (T-Verif 'Un vrai PDF' $pdfOk) )

$lot += Req 'D. Roles et isolation' '15 - Le Budget na pas la route generale = 403' POST '/api/v1/recus/{{recuPdfId}}/pdf' -Tests @( (T-Statut 403) )

$lot += Connexion 'D. Roles et isolation' 'demobBudget' 'budget.demob' '16'

$lot += Req 'D. Roles et isolation' '17 - Un autre institut ne peut pas imprimer ce recu = 404' POST '/api/v1/recus/mes-recus-du-jour/{{recuBudgetId}}/pdf' -Tests @( (T-Statut 404) )

$lot += Connexion 'D. Roles et isolation' 'demobSgac' 'sgac.demob' '18'

$lot += Req 'D. Roles et isolation' '19 - Le SGAC dun autre institut = 404' POST '/api/v1/recus/{{recuPdfId}}/pdf' -Tests @( (T-Statut 404) )

$lot += Req 'D. Roles et isolation' '20 - SANS jeton = 401' POST '/api/v1/recus/{{recuPdfId}}/pdf' -SansAuth -Tests @( (T-Statut 401) )

Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B6d (PDF des recus)' -Requetes $lot -Sortie 'postman/B6d-Pdf.postman_collection.json'