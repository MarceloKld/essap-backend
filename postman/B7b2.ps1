. "$PSScriptRoot\generer.ps1"
$mdp = 'Essap@Dev2026'
$hDemo = @{ 'X-Institut-Id' = '{{institutDemoId}}' }
$hDemoB = @{ 'X-Institut-Id' = '{{institutBId}}' }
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
# Le nom du fichier est dans l'en-tete Content-Disposition
$entetes = "var cd = pm.response.headers.get('Content-Disposition') || ''; pm.expect(cd).to.include('attachment'); pm.expect(pm.response.headers.get('Cache-Control')).to.include('no-store');"
$pdfOk = "pm.expect(pm.response.headers.get('Content-Type')).to.include('application/pdf'); pm.expect(pm.response.text().slice(0, 4)).to.eql('%PDF');"
$base = '/api/v1/jury/liste/'
$filtre = '?anneeId={{anneeId}}&classeCode=L2&q=DM250902&statut=AUCUN'

# ---------- A. PREPARATION ----------
$lot += Req 'A. Preparation' '01 - Connexion sgac.demo' POST '/api/v1/auth/connexion' -SansAuth `
    -Avant @(
        "var kin = new Date(Date.now() + 3600000);",
        "pm.environment.set('hier', new Date(kin.getTime() - 86400000).toISOString().slice(0, 10));"
    ) `
    -Corps @{ identifiant = 'sgac.demo'; motDePasse = $mdp } `
    -Tests @(
        (T-Statut 200),
        "if (j) { pm.environment.set('sgacToken', j.jetonAcces); pm.environment.set('sgacExpire', String(Date.now() + j.expireDansSecondes * 1000)); }"
    )
$lot += Connexion 'A. Preparation' 'dg' 'dg.demo' '02'

$lot += Req 'A. Preparation' '03 - Identifiant de lInstitut DEMO-LOCAL' GET '/api/v1/instituts?q=DEMO-LOCAL' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('institutDemoId', String(j.donnees[0].id)); }" )
$lot += Req 'A. Preparation' '04 - Identifiant de lInstitut DEMO-B' GET '/api/v1/instituts?q=DEMO-B' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('institutBId', String(j.donnees[0].id)); }" )
$lot += Req 'A. Preparation' '05 - Lannee scolaire active' GET '/api/v1/rapports/annuel' `
    -Entetes $hDemo -Tests @( (T-Statut 200), "if (j) { pm.environment.set('anneeId', String(j.periode.anneeScolaire.id)); }" )

# ---------- B. LES QUATRE EXPORTS (SGAC) ----------
$lot += Req 'B. Les exports' '06 - Excel : DM250902, statut AUCUN' GET ($base + 'excel' + $filtre) `
    -Avant (Restaurer 'sgac') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Un fichier Excel (archive PK), de taille plausible' "pm.expect(pm.response.headers.get('Content-Type')).to.include('spreadsheetml'); pm.expect(pm.response.text().slice(0, 2)).to.eql('PK'); pm.expect(pm.response.size().body).to.be.above(4000);"),
        (T-Verif 'Telechargement, nom liste-jury-L2-..., jamais en cache' ($entetes + " pm.expect(cd).to.include('liste-jury-L2-'); pm.expect(cd).to.include('.xlsx');")),
        "var m = /filename=([^;]+)/.exec(pm.response.headers.get('Content-Disposition') || ''); if (m) { pm.environment.set('fichierExcel', m[1].split(String.fromCharCode(34)).join('')); }"
    )
$lot += Req 'B. Les exports' '07 - Word : meme filtre' GET ($base + 'word' + $filtre) `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Un fichier Word (archive PK), de taille plausible' "pm.expect(pm.response.headers.get('Content-Type')).to.include('wordprocessingml'); pm.expect(pm.response.text().slice(0, 2)).to.eql('PK'); pm.expect(pm.response.size().body).to.be.above(4000);"),
        (T-Verif 'Nom liste-jury-L2-....docx' ($entetes + " pm.expect(cd).to.include('liste-jury-L2-'); pm.expect(cd).to.include('.docx');"))
    )
$lot += Req 'B. Les exports' '08 - PDF : meme filtre' GET ($base + 'pdf' + $filtre) `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Un PDF de taille plausible' ($pdfOk + " pm.expect(pm.response.size().body).to.be.above(1500);")),
        (T-Verif 'Nom liste-jury-L2-....pdf' ($entetes + " pm.expect(cd).to.include('liste-jury-L2-'); pm.expect(cd).to.include('.pdf');"))
    )
$lot += Req 'B. Les exports' '09 - La liste daffichage en PDF (L1, en ordre / non en ordre)' GET '/api/v1/jury/affichage/pdf?anneeId={{anneeId}}&classeCode=L1' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Un PDF de taille plausible' ($pdfOk + " pm.expect(pm.response.size().body).to.be.above(1500);")),
        (T-Verif 'Nom affichage-L1-...' ($entetes + " pm.expect(cd).to.include('affichage-L1-'); pm.expect(cd).to.include('.pdf');"))
    )
$lot += Req 'B. Les exports' '10 - Excel de la veille, avec dette ancienne : la date figure dans le nom du fichier' GET ($base + 'excel?anneeId={{anneeId}}&classeCode=L2&q=DM250902&detteAncienne=true&dateReference={{hier}}') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Un fichier Excel' "pm.expect(pm.response.text().slice(0, 2)).to.eql('PK'); pm.expect(pm.response.size().body).to.be.above(4000);"),
        (T-Verif 'Le nom indique la date de la situation' "pm.expect(pm.response.headers.get('Content-Disposition')).to.include('-au-' + pm.environment.get('hier'));")
    )
$lot += Req 'B. Les exports' '11 - PDF de toute la classe L1 (sexe F)' GET ($base + 'pdf?anneeId={{anneeId}}&classeCode=L1&sexe=F') `
    -Tests @( (T-Statut 200), (T-Verif 'Un PDF de taille plausible' ($pdfOk + " pm.expect(pm.response.size().body).to.be.above(1500);")) )

# ---------- C. REFUS ----------
$lot += Req 'C. Refus' '12 - Excel sans classe = 400' GET ($base + 'excel?anneeId={{anneeId}}') -Tests @( (T-Statut 400) )
$lot += Req 'C. Refus' '13 - Word avec une classe inconnue = 400' GET ($base + 'word?anneeId={{anneeId}}&classeCode=Z9') -Tests @( (T-Statut 400) )
$lot += Req 'C. Refus' '14 - PDF avec une date dans le futur = 400' GET ($base + 'pdf?anneeId={{anneeId}}&classeCode=L1&dateReference=2099-01-01') -Tests @( (T-Statut 400) )
$lot += Req 'C. Refus' '15 - Excel pour une annee inconnue = 404' GET ($base + 'excel?anneeId=999999&classeCode=L1') -Tests @( (T-Statut 404) )
$lot += Req 'C. Refus' '16 - Affichage sans classe = 400' GET '/api/v1/jury/affichage/pdf?anneeId={{anneeId}}' -Tests @( (T-Statut 400) )
$lot += Req 'C. Refus' '17 - Statut inconnu = 400' GET ($base + 'pdf?anneeId={{anneeId}}&classeCode=L1&statut=VOL') -Tests @( (T-Statut 400) )

# ---------- D. ROLES ----------
$lot += Connexion 'D. Roles' 'budget' 'budget.demo' '18'
$lot += Req 'D. Roles' '19 - Le Budget ne telecharge PAS la liste = 403' GET ($base + 'excel?anneeId={{anneeId}}&classeCode=L1') -Tests @( (T-Statut 403) )
$lot += Req 'D. Roles' '20 - Le Budget ne telecharge PAS laffichage = 403' GET '/api/v1/jury/affichage/pdf?anneeId={{anneeId}}&classeCode=L1' -Tests @( (T-Statut 403) )
$lot += Req 'D. Roles' '21 - SANS jeton = 401' GET ($base + 'excel?anneeId=1&classeCode=L1') -SansAuth -Tests @( (T-Statut 401) )

# ---------- E. LE JOURNAL DES EXPORTS : QUI, QUAND, QUEL FILTRE ----------
$lot += Req 'E. Journal des exports' '22 - Le DG voit les six exports de cet essai, du plus recent au plus ancien' GET '/api/v1/jury/exports?limite=10' `
    -Avant (Restaurer 'dg') -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Formats et types, dans lordre' "var s = j.donnees.slice(0, 6); pm.expect(s.length).to.eql(6); pm.expect(s.map(function (e) { return e.format; })).to.eql(['pdf', 'xlsx', 'pdf', 'pdf', 'docx', 'xlsx']); pm.expect(s.map(function (e) { return e.type; })).to.eql(['LISTE', 'LISTE', 'AFFICHAGE', 'LISTE', 'LISTE', 'LISTE']);"),
        (T-Verif 'QUI et QUAND : sgac.demo, dans les 10 dernieres minutes, avec son adresse' "var s = j.donnees.slice(0, 6); pm.expect(s.every(function (e) { return e.utilisateur && e.utilisateur.nomUtilisateur === 'sgac.demo' && Date.now() - Date.parse(e.creeLe) < 600000 && typeof e.adresseIp === 'string'; })).to.eql(true);"),
        (T-Verif 'QUEL FILTRE : la liste de la veille avec dette ancienne' "var e = j.donnees[1]; pm.expect(e.classe).to.eql('L2'); pm.expect(e.dateReference).to.eql(pm.environment.get('hier')); pm.expect(e.filtre.detteAncienne).to.eql(true); pm.expect(e.filtre.recherche).to.eql('DM250902'); pm.expect(e.lignes).to.eql(1);"),
        (T-Verif 'QUEL FILTRE : le Word du statut AUCUN' "var e = j.donnees[4]; pm.expect(e.classe).to.eql('L2'); pm.expect(e.filtre.statut).to.eql('AUCUN'); pm.expect(e.lignes).to.eql(1); pm.expect(e.annee).to.be.a('string');"),
        (T-Verif 'QUEL FILTRE : le PDF de la classe L1, sexe F' "var e = j.donnees[0]; pm.expect(e.classe).to.eql('L1'); pm.expect(e.filtre.sexe).to.eql('F');"),
        (T-Verif 'La liste daffichage est tracee aussi, avec son effectif' "var e = j.donnees[2]; pm.expect(e.type).to.eql('AFFICHAGE'); pm.expect(e.classe).to.eql('L1'); pm.expect(e.lignes).to.be.a('number');"),
        (T-Verif 'Le nom du fichier est garde' "pm.expect(j.donnees[5].fichier).to.eql(pm.environment.get('fichierExcel')); pm.expect(j.donnees[5].id).to.be.a('string');")
    )
$lot += Req 'E. Journal des exports' '23 - Filtre : seulement les Word' GET '/api/v1/jury/exports?format=docx&limite=20' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Tous des docx, au moins un' "pm.expect(j.donnees.length).to.be.at.least(1); pm.expect(j.donnees.every(function (e) { return e.format === 'docx'; })).to.eql(true);") )
$lot += Req 'E. Journal des exports' '24 - Pagination' GET '/api/v1/jury/exports?limite=2&page=2' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Deux lignes au plus, au moins 6 exports au total' "pm.expect(j.donnees.length).to.be.at.most(2); pm.expect(j.pagination.total).to.be.at.least(6);") )
$lot += Req 'E. Journal des exports' '25 - Format inconnu = 400' GET '/api/v1/jury/exports?format=exe' -Entetes $hDemo -Tests @( (T-Statut 400) )

$lot += Req 'E. Journal des exports' '26 - Un refus ne laisse AUCUNE trace dexport' GET '/api/v1/jury/exports?limite=1' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Le plus recent est toujours le PDF de L1 (les refus nont rien ecrit)' "pm.expect(j.donnees[0].format).to.eql('pdf'); pm.expect(j.donnees[0].classe).to.eql('L1'); pm.expect(j.donnees[0].filtre.sexe).to.eql('F');") )

$lot += Req 'E. Journal des exports' '27 - Le SGAC ne voit PAS le journal = 403' GET '/api/v1/jury/exports' -Avant (Restaurer 'sgac') -Tests @( (T-Statut 403) )
$lot += Req 'E. Journal des exports' '28 - Le Budget ne voit PAS le journal = 403' GET '/api/v1/jury/exports' -Avant (Restaurer 'budget') -Tests @( (T-Statut 403) )
$lot += Req 'E. Journal des exports' '29 - SANS jeton = 401' GET '/api/v1/jury/exports' -SansAuth -Tests @( (T-Statut 401) )

# ---------- F. ISOLATION ----------
$lot += Req 'F. Isolation' '30 - Le journal de DEMO-B ne contient pas les exports de DEMO-LOCAL' GET '/api/v1/jury/exports?limite=50' `
    -Avant (Restaurer 'dg') -Entetes $hDemoB `
    -Tests @( (T-Statut 200), (T-Verif 'Aucun fichier de DEMO-LOCAL' "pm.expect(j.donnees.every(function (e) { return e.fichier !== pm.environment.get('fichierExcel'); })).to.eql(true);") )
$lot += Connexion 'F. Isolation' 'demob' 'sgac.demob' '31'
$lot += Req 'F. Isolation' '32 - Un autre institut ne telecharge pas lannee de DEMO-LOCAL = 404' GET ($base + 'excel?anneeId={{anneeId}}&classeCode=L1') -Tests @( (T-Statut 404) )

Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B7b-2 (exports Excel, Word, PDF et journal des exports)' -Requetes $lot -Sortie 'postman/B7b2-Exports.postman_collection.json'