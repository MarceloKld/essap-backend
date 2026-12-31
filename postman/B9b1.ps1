. "$PSScriptRoot\generer.ps1"
$mdp = 'Essap@Dev2026'
$naiss = '2005-04-20'
$lot = @()
$attente = @( "setTimeout(function () {}, 3000);" )
$script:n = 0
function Titre([string]$texte) { $script:n++; return ('{0:00} - {1}' -f $script:n, $texte) }
function Restaurer($role) {
    @( "pm.environment.set('accessToken', pm.environment.get('${role}Token'));", "pm.environment.set('accessExpireAt', String(Date.now() + 600000));" )
}
function Connexion($dossier, $role, $identifiant) {
    Req $dossier (Titre "Connexion $identifiant") POST '/api/v1/auth/connexion' -SansAuth `
        -Corps @{ identifiant = $identifiant; motDePasse = $mdp } `
        -Tests @(
            (T-Statut 200),
            "if (j) { pm.environment.set('${role}Token', j.jetonAcces); pm.environment.set('${role}Expire', String(Date.now() + j.expireDansSecondes * 1000)); }"
        )
}
function Cle($nom) { @{ 'Idempotency-Key' = "$nom-{{suffixe}}" } }
function Ident($lettre, $dn = $naiss) { @{ matricule = "{{matricule$lettre}}"; dateNaissance = $dn } }
function Etudiant($dossier, $lettre) {
    $r = @()
    $r += Req $dossier (Titre "Question anti-robot ($lettre)") GET '/api/v1/public/inscription/DEMO-LOCAL/captcha' -SansAuth `
        -Tests @(
            (T-Statut 200),
            "if (j) { var m = /(\d+)\s*\+\s*(\d+)/.exec(j.question); pm.environment.set('captchaJeton', j.jeton); pm.environment.set('captchaReponse', String(Number(m[1]) + Number(m[2]))); }"
        )
    $r += Req $dossier (Titre "Demande dinscription de $lettre") POST '/api/v1/public/inscription/DEMO-LOCAL' -SansAuth `
        -Avant $attente `
        -Corps @{
            nom = "Chg$lettre{{suffixe}}"; postnom = 'Postman'; prenom = 'B9b1'; sexe = 'F'; dateNaissance = $naiss
            etatCivil = 'CELIBATAIRE'; lieuNaissance = 'Kinshasa'; nationalite = 'Congolaise'; telephone = ('{{tel' + $lettre + '}}'); adresse = 'Gombe'
            contactUrgenceNom = 'Parent Test'; contactUrgenceTelephone = '0899999999'
            dernierDiplome = 'Diplome detat'; anneeObtention = 2023; etablissementOrigine = 'Lycee Postman'; villePaysOrigine = 'Kinshasa / RDC'
            classeCode = 'L1'; captchaJeton = '{{captchaJeton}}'; captchaReponse = '{{captchaReponse}}'
        } `
        -Tests @( (T-Statut 201) )
    $r += Req $dossier (Titre "Le SGAC retrouve la demande de $lettre") GET "/api/v1/demandes-inscription?statut=EN_ATTENTE&q=Chg$lettre{{suffixe}}" `
        -Avant (Restaurer 'sgac') -Tests @( (T-Statut 200), "if (j) { pm.environment.set('demandeId', j.donnees[0].id); }" )
    $r += Req $dossier (Titre "Le SGAC finalise $lettre") POST '/api/v1/demandes-inscription/{{demandeId}}/finaliser' `
        -Corps @{ piecesFournies = @('DIPLOME', 'IDENTITE'); faitA = 'Kinshasa' } `
        -Tests @( (T-Statut 200), "if (j) { pm.environment.set('matricule$lettre', j.etudiant.matricule); }" )
    return $r
}
$trouver = "var f = function (c) { return j.frais.filter(function (x) { return x.categorie === c; })[0]; };"

# ---------- A. PREPARATION ----------
$lot += Req 'A. Preparation' (Titre 'Connexion budget.demo') POST '/api/v1/auth/connexion' -SansAuth `
    -Avant @(
        "var s = String(Date.now()).slice(-8);",
        "pm.environment.set('suffixe', s);",
        "pm.environment.set('telX', '+2439' + s);",
        "pm.environment.set('telY', '+2439' + String((Number(s) + 1) % 100000000).padStart(8, '0'));"
    ) `
    -Corps @{ identifiant = 'budget.demo'; motDePasse = $mdp } `
    -Tests @(
        (T-Statut 200),
        "if (j) { pm.environment.set('budgetToken', j.jetonAcces); pm.environment.set('budgetExpire', String(Date.now() + j.expireDansSecondes * 1000)); }"
    )
$lot += Connexion 'A. Preparation' 'sgac' 'sgac.demo'
$lot += Etudiant 'A. Preparation' 'X'
$lot += Etudiant 'A. Preparation' 'Y'
$lot += Req 'A. Preparation' (Titre 'Guichet : identifiants des frais') GET '/api/v1/paiements/guichet?matricule={{matriculeX}}' `
    -Avant (Restaurer 'budget') `
    -Tests @(
        (T-Statut 200),
        "if (j) { var f = j.frais; pm.environment.set('fraisInscId', f.filter(function (x) { return x.categorie === 'INSCRIPTION'; })[0].fraisId); pm.environment.set('fraisMinervalId', f.filter(function (x) { return x.categorie === 'MINERVAL'; })[0].fraisId); }"
    )
$lot += Req 'A. Preparation' (Titre 'X : inscription 50 USD') POST '/api/v1/paiements' -Entetes (Cle 'cx1') `
    -Corps @{ matricule = '{{matriculeX}}'; fraisId = '{{fraisInscId}}'; montant = 50; devise = 'USD'; mode = 'ESPECES' } -Tests @( (T-Statut 201) )
$lot += Req 'A. Preparation' (Titre 'X : minerval 100 USD') POST '/api/v1/paiements' -Entetes (Cle 'cx2') `
    -Corps @{ matricule = '{{matriculeX}}'; fraisId = '{{fraisMinervalId}}'; montant = 100; devise = 'USD'; mode = 'ESPECES' } -Tests @( (T-Statut 201) )
$lot += Req 'A. Preparation' (Titre 'Y : inscription 50 USD') POST '/api/v1/paiements' -Entetes (Cle 'cy1') `
    -Corps @{ matricule = '{{matriculeY}}'; fraisId = '{{fraisInscId}}'; montant = 50; devise = 'USD'; mode = 'ESPECES' } -Tests @( (T-Statut 201) )

# ---------- B. LA MEMOIRE COURTE ET SON INVALIDATION ----------
$lot += Req 'B. Memoire et invalidation' (Titre 'Situation de X : premier calcul') POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'X') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Minerval paye : 100' ($trouver + " pm.expect(f('MINERVAL').paye).to.eql('100.00');")),
        "if (j) { pm.environment.set('genere1', j.genereLe); var p = j.paiements.filter(function (x) { return x.montant === '100.00'; })[0]; pm.environment.set('recuXId', p.recu.id); }"
    )
$lot += Req 'B. Memoire et invalidation' (Titre 'MEME demande : servie depuis la memoire (meme date de calcul)') POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'X') `
    -Tests @( (T-Statut 200), (T-Verif 'La date de calcul na pas bouge : aucun recalcul' "pm.expect(j.genereLe).to.eql(pm.environment.get('genere1'));") )
$lot += Req 'B. Memoire et invalidation' (Titre 'Situation de Y : SES donnees, jamais celles de X') POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'Y') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Y est Y, avec sa seule inscription payee' ($trouver + " pm.expect(j.etudiant.matricule).to.eql(pm.environment.get('matriculeY')); pm.expect(f('INSCRIPTION').paye).to.eql('50.00'); pm.expect(f('MINERVAL').paye).to.eql('0.00');"))
    )
$lot += Req 'B. Memoire et invalidation' (Titre 'Le Budget enregistre 50 USD de plus de minerval pour X') POST '/api/v1/paiements' -Entetes (Cle 'cx3') `
    -Avant (Restaurer 'budget') -Corps @{ matricule = '{{matriculeX}}'; fraisId = '{{fraisMinervalId}}'; montant = 50; devise = 'USD'; mode = 'ESPECES' } -Tests @( (T-Statut 201) )
$lot += Req 'B. Memoire et invalidation' (Titre 'Situation de X : le nouveau paiement est visible AUSSITOT (150), la valeur dhier nest pas resservie') POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'X') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Minerval paye : 150, et un nouveau calcul a eu lieu' ($trouver + " pm.expect(f('MINERVAL').paye).to.eql('150.00'); pm.expect(f('MINERVAL').reste).to.eql('150.00'); pm.expect(j.genereLe).to.not.eql(pm.environment.get('genere1')); pm.expect(j.paiements.length).to.eql(3);")),
        "if (j) { pm.environment.set('genere2', j.genereLe); }"
    )
$lot += Req 'B. Memoire et invalidation' (Titre 'Encore : de nouveau servie depuis la memoire') POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'X') `
    -Tests @( (T-Statut 200), (T-Verif 'Meme date de calcul que la precedente' "pm.expect(j.genereLe).to.eql(pm.environment.get('genere2'));") )

# ---------- C. ETAG DANS L'ESPACE CONNECTE ----------
$lot += Req 'C. ETag et espace connecte' (Titre 'Connexion de X') POST '/api/v1/auth/connexion-etudiant' -SansAuth `
    -Corps @{ matricule = '{{matriculeX}}'; dateNaissance = $naiss } `
    -Tests @(
        (T-Statut 200),
        "if (j) { pm.environment.set('etudiantToken', j.jetonAcces); pm.environment.set('etudiantExpire', String(Date.now() + j.expireDansSecondes * 1000)); }"
    )
$lot += Req 'C. ETag et espace connecte' (Titre 'X envoie sa photo (obligatoire)') PUT '/api/v1/etudiant/profil/photo' `
    -Avant (Restaurer 'etudiant') -Fichier @{ champ = 'fichier'; chemin = 'fichiers-test/photo-test.png' } -Tests @( (T-Statut 200) )
$lot += Req 'C. ETag et espace connecte' (Titre 'Mes finances : 200 avec un ETag, copie a REVALIDER a chaque fois') GET '/api/v1/etudiant/finances' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'ETag present, private et no-cache (et non plus no-store)' "var cc = pm.response.headers.get('Cache-Control'); pm.expect(cc).to.include('private'); pm.expect(cc).to.include('no-cache'); pm.expect(cc).to.not.include('no-store'); pm.expect(pm.response.headers.get('ETag')).to.match(/^W\/./);"),
        "pm.environment.set('etag1', pm.response.headers.get('ETag'));"
    )
$lot += Req 'C. ETag et espace connecte' (Titre 'Avec le MEME ETag : 304, sans corps') GET '/api/v1/etudiant/finances' -Entetes @{ 'If-None-Match' = '{{etag1}}'; 'Cache-Control' = 'max-age=0' } `
    -Tests @( (T-Statut 304), (T-Verif 'Aucun corps' "pm.expect(pm.response.text()).to.eql('');") )
$lot += Req 'C. ETag et espace connecte' (Titre 'Le Budget enregistre encore 50 USD pour X') POST '/api/v1/paiements' -Entetes (Cle 'cx4') `
    -Avant (Restaurer 'budget') -Corps @{ matricule = '{{matriculeX}}'; fraisId = '{{fraisMinervalId}}'; montant = 50; devise = 'USD'; mode = 'ESPECES' } -Tests @( (T-Statut 201) )
$lot += Req 'C. ETag et espace connecte' (Titre 'Avec LANCIEN ETag : 200, les nouvelles donnees et un nouvel ETag') GET '/api/v1/etudiant/finances' `
    -Avant (Restaurer 'etudiant') -Entetes @{ 'If-None-Match' = '{{etag1}}'; 'Cache-Control' = 'max-age=0' } `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Minerval paye : 200, ETag different' ($trouver + " pm.expect(f('MINERVAL').paye).to.eql('200.00'); pm.expect(pm.response.headers.get('ETag')).to.not.eql(pm.environment.get('etag1'));"))
    )

# ---------- D. ETAG DE LA VERIFICATION PUBLIQUE ----------
$lot += Req 'D. Verification publique' (Titre 'Le recu numerique de X (pour obtenir son code)') POST '/api/v1/public/portail/recus/{{recuXId}}' -SansAuth -Corps (Ident 'X') `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('recuXNumero', j.numero); pm.environment.set('codeX', j.verification.code); }" )
$lot += Req 'D. Verification publique' (Titre 'Verification : mise en memoire de 30 s et ETag') GET '/api/v1/public/verification/{{recuXNumero}}?c={{codeX}}' -SansAuth `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Cache-Control public et ETag' "pm.expect(pm.response.headers.get('Cache-Control')).to.include('public'); pm.expect(pm.response.headers.get('ETag')).to.match(/^W\/./);"),
        "pm.environment.set('etagV', pm.response.headers.get('ETag'));"
    )
$lot += Req 'D. Verification publique' (Titre 'Meme ETag : 304 sans corps') GET '/api/v1/public/verification/{{recuXNumero}}?c={{codeX}}' -SansAuth -Entetes @{ 'If-None-Match' = '{{etagV}}'; 'Cache-Control' = 'max-age=0' } `
    -Tests @( (T-Statut 304), (T-Verif 'Aucun corps' "pm.expect(pm.response.text()).to.eql('');") )

# ---------- E. LES LIMITES : UNE RAFALE ----------
for ($i = 1; $i -le 35; $i++) {
    $tests = @( (T-Verif 'Refusee (401) ou limitee (429), jamais acceptee' "pm.expect([401, 429]).to.include(pm.response.code);") )
    if ($i -eq 35) {
        $tests += (T-Verif 'La derniere est LIMITEE : message francais, Retry-After et delai' "pm.expect(pm.response.code).to.eql(429); pm.expect(j.message).to.include('Réessayez dans quelques instants'); pm.expect(j.statusCode).to.eql(429); pm.expect(Number(pm.response.headers.get('Retry-After'))).to.be.at.least(1); pm.expect(j.reessayerDansSecondes).to.be.a('number');")
    }
    $lot += Req 'E. Limites' (Titre "Rafale $i sur 35 : mauvaise date pour Y") POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'Y' '2001-01-01') -Tests $tests
}

Write-Host ("Requetes dans la collection : {0}" -f $lot.Count) -ForegroundColor Cyan
Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B9b-1 (memoire courte, ETag, limites)' -Requetes $lot -Sortie 'postman/B9b1-Charge.postman_collection.json'