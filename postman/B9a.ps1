. "$PSScriptRoot\generer.ps1"
$mdp = 'Essap@Dev2026'
$naiss = '2005-04-20'
$hDemo = @{ 'X-Institut-Id' = '{{institutDemoId}}' }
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
function IdentAnnee($lettre, $anneeVar) { $c = Ident $lettre; $c['anneeId'] = "{{$anneeVar}}"; return $c }

# Cree un etudiant de L1 par le vrai parcours : question, demande, le SGAC la retrouve, puis la finalise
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
            nom = "Port$lettre{{suffixe}}"; postnom = 'Postman'; prenom = 'B9a'; sexe = 'F'; dateNaissance = $naiss
            etatCivil = 'CELIBATAIRE'; lieuNaissance = 'Kinshasa'; nationalite = 'Congolaise'; telephone = ('{{tel' + $lettre + '}}'); adresse = 'Gombe'
            contactUrgenceNom = 'Parent Test'; contactUrgenceTelephone = '0899999999'
            dernierDiplome = 'Diplome detat'; anneeObtention = 2023; etablissementOrigine = 'Lycee Postman'; villePaysOrigine = 'Kinshasa / RDC'
            classeCode = 'L1'; captchaJeton = '{{captchaJeton}}'; captchaReponse = '{{captchaReponse}}'
        } `
        -Tests @( (T-Statut 201) )
    $r += Req $dossier (Titre "Le SGAC retrouve la demande de $lettre") GET "/api/v1/demandes-inscription?statut=EN_ATTENTE&q=Port$lettre{{suffixe}}" `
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
$lot += Connexion 'A. Preparation' 'sa' 'superadmin'
$lot += Req 'A. Preparation' (Titre 'Identifiant de lInstitut DEMO-LOCAL') GET '/api/v1/instituts?q=DEMO-LOCAL' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('institutDemoId', String(j.donnees[0].id)); }" )
$lot += Etudiant 'A. Preparation' 'X'
$lot += Etudiant 'A. Preparation' 'Y'
$lot += Req 'A. Preparation' (Titre 'Guichet : identifiants des frais') GET '/api/v1/paiements/guichet?matricule={{matriculeX}}' `
    -Avant (Restaurer 'budget') `
    -Tests @(
        (T-Statut 200),
        "if (j) { var f = j.frais; pm.environment.set('fraisInscId', f.filter(function (x) { return x.categorie === 'INSCRIPTION'; })[0].fraisId); pm.environment.set('fraisMinervalId', f.filter(function (x) { return x.categorie === 'MINERVAL'; })[0].fraisId); }"
    )
$lot += Req 'A. Preparation' (Titre 'X : inscription 50 USD') POST '/api/v1/paiements' -Entetes (Cle 'px1') `
    -Corps @{ matricule = '{{matriculeX}}'; fraisId = '{{fraisInscId}}'; montant = 50; devise = 'USD'; mode = 'ESPECES' } -Tests @( (T-Statut 201) )
$lot += Req 'A. Preparation' (Titre 'X : minerval 100 USD (sera corrige en 150)') POST '/api/v1/paiements' -Entetes (Cle 'px2') `
    -Corps @{ matricule = '{{matriculeX}}'; fraisId = '{{fraisMinervalId}}'; montant = 100; devise = 'USD'; mode = 'ESPECES' } `
    -Tests @( (T-Statut 201), (T-Garder 'pMinervalId' 'j.id') )
$lot += Req 'A. Preparation' (Titre 'Un recu qui nest PAS celui de X') GET '/api/v1/recus?limite=50' `
    -Avant (Restaurer 'sgac') `
    -Tests @( (T-Statut 200), "if (j) { var r = j.donnees.filter(function (x) { return x.contenu.etudiant.matricule !== pm.environment.get('matriculeX'); })[0]; pm.environment.set('recuAutreId', r.id); }" )

# ---------- B. LE PORTAIL PUBLIC : LA SITUATION ----------
$lot += Req 'B. Portail public' (Titre 'La situation de X, SANS connexion') POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'X') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Pas de mise en memoire (donnees personnelles)' "pm.expect(pm.response.headers.get('Cache-Control')).to.include('no-store');"),
        (T-Verif 'Institut, etudiant, annee et classe' "pm.expect(j.institut.code).to.eql('DEMO-LOCAL'); pm.expect(j.institut.nom).to.be.a('string'); pm.expect(j.etudiant.matricule).to.eql(pm.environment.get('matriculeX')); pm.expect(j.annee.classe.code).to.eql('L1'); pm.expect(['INSCRIPTION', 'REINSCRIPTION', 'IMPORTE']).to.include(j.annee.type); pm.expect(j.annees.length).to.be.at.least(1); pm.expect(j.annees[0].classe).to.eql('L1');"),
        (T-Verif 'Linscription est soldee : 50 payes sur 50' ($trouver + " var i = f('INSCRIPTION'); pm.expect(i.total).to.eql('50.00'); pm.expect(i.paye).to.eql('50.00'); pm.expect(i.reste).to.eql('0.00'); pm.expect(i.etat).to.eql('SOLDEE');")),
        (T-Verif 'Le minerval : 100 payes sur 300, reste 200, avec ses tranches' ($trouver + " var m = f('MINERVAL'); pm.expect(m.total).to.eql('300.00'); pm.expect(m.paye).to.eql('100.00'); pm.expect(m.reste).to.eql('200.00'); pm.expect(m.tranches.length).to.be.at.least(1); pm.expect(m.tranches[0]).to.have.property('echeanceLe');")),
        (T-Verif 'Les deux paiements, chacun avec son numero de recu' "pm.expect(j.paiements.length).to.eql(2); var p = j.paiements.filter(function (x) { return x.montant === '100.00'; })[0]; pm.expect(p.devise).to.eql('USD'); pm.expect(p.mode).to.eql('ESPECES'); pm.expect(p.recu.numero).to.match(/^R-DM/); pm.expect(j.paiements.every(function (x) { return x.recu && x.recu.id; })).to.eql(true);"),
        (T-Verif 'Dette, statut, pas de dette ancienne' "pm.expect(Number(j.totaux.resteUsd)).to.be.at.least(200); pm.expect(['A_PAYER', 'EN_RETARD']).to.include(j.statut); pm.expect(j.dettesAnterieures).to.eql([]); pm.expect(j.echeances).to.be.an('array');"),
        (T-Verif 'Reponse minimale : ni la date de naissance, ni le telephone de letudiant' "var t = JSON.stringify(j); pm.expect(t).to.not.include('2005-04-20'); pm.expect(t).to.not.include('dateNaissance'); pm.expect(Object.keys(j.etudiant).sort()).to.eql(['matricule', 'nom', 'photoManquante', 'photoMiniatureUrl', 'photoUrl']); pm.expect(j.etudiant.photoManquante).to.eql(true); pm.expect(j.etudiant.photoUrl).to.eql(null);"),
        "if (j) { pm.environment.set('anneeXId', String(j.annee.anneeId)); var p = j.paiements.filter(function (x) { return x.montant === '100.00'; })[0]; pm.environment.set('recuMinervalId', p.recu.id); pm.environment.set('recuMinervalNumero', p.recu.numero); }"
    )
$lot += Req 'B. Portail public' (Titre 'Meme situation avec lannee choisie') POST '/api/v1/public/portail/situation' -SansAuth -Corps (IdentAnnee 'X' 'anneeXId') `
    -Tests @( (T-Statut 200), (T-Verif 'La bonne annee' "pm.expect(String(j.annee.anneeId)).to.eql(pm.environment.get('anneeXId'));") )
$lot += Req 'B. Portail public' (Titre 'Une annee qui nest pas celle de letudiant = 404') POST '/api/v1/public/portail/situation' -SansAuth -Corps (IdentAnnee 'X' 'anneeInconnue') -Avant @( "pm.environment.set('anneeInconnue', '999999');" ) -Tests @( (T-Statut 404) )
$lot += Req 'B. Portail public' (Titre 'Le matricule en minuscules marche aussi') POST '/api/v1/public/portail/situation' -SansAuth `
    -Corps @{ matricule = '{{matriculeXMin}}'; dateNaissance = $naiss } -Avant @( "pm.environment.set('matriculeXMin', pm.environment.get('matriculeX').toLowerCase());" ) `
    -Tests @( (T-Statut 200), (T-Verif 'Le meme etudiant' "pm.expect(j.etudiant.matricule).to.eql(pm.environment.get('matriculeX'));") )

# ---------- C. ECHECS : MEME REPONSE PARTOUT ----------
$lot += Req 'C. Echecs' (Titre 'Date de naissance fausse = 401') POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'X' '2005-04-21') `
    -Tests @( (T-Statut 401), "if (j) { pm.environment.set('msgEchec', j.message); }" )
$lot += Req 'C. Echecs' (Titre 'Matricule INCONNU = 401 avec EXACTEMENT le meme message') POST '/api/v1/public/portail/situation' -SansAuth `
    -Corps @{ matricule = 'ZZ99999999'; dateNaissance = $naiss } `
    -Tests @( (T-Statut 401), (T-Verif 'Aucune piste : meme message' "pm.expect(j.message).to.eql(pm.environment.get('msgEchec'));") )
$lot += Req 'C. Echecs' (Titre 'Date mal ecrite = 400') POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'X' '20/04/2005') -Tests @( (T-Statut 400) )
$lot += Req 'C. Echecs' (Titre 'Matricule mal forme = 400') POST '/api/v1/public/portail/situation' -SansAuth -Corps @{ matricule = 'a b'; dateNaissance = $naiss } -Tests @( (T-Statut 400) )
$lot += Req 'C. Echecs' (Titre 'Propriete inconnue = 400') POST '/api/v1/public/portail/situation' -SansAuth -Corps @{ matricule = '{{matriculeX}}'; dateNaissance = $naiss; admin = $true } -Tests @( (T-Statut 400) )
$lot += Req 'C. Echecs' (Titre 'Sans corps = 400') POST '/api/v1/public/portail/situation' -SansAuth -Corps @{} -Tests @( (T-Statut 400) )

# ---------- D. VERROUILLAGE (partage avec la connexion etudiant) ----------
for ($i = 1; $i -le 5; $i++) {
    $lot += Req 'D. Verrouillage' (Titre "Y : tentative $i avec une mauvaise date") POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'Y' '2001-01-01') -Tests @( (T-Statut 401) )
}
$lot += Req 'D. Verrouillage' (Titre 'Y : apres 5 echecs, MEME avec la bonne date = 401 (verrouille)') POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'Y') `
    -Tests @( (T-Statut 401), (T-Verif 'Toujours le meme message' "pm.expect(j.message).to.eql(pm.environment.get('msgEchec'));") )
$lot += Req 'D. Verrouillage' (Titre 'Y : la connexion etudiant est AUSSI verrouillee (meme compteur)') POST '/api/v1/auth/connexion-etudiant' -SansAuth `
    -Corps @{ matricule = '{{matriculeY}}'; dateNaissance = $naiss } -Tests @( (T-Statut 401) )
$lot += Req 'D. Verrouillage' (Titre 'X nest pas affecte : sa situation reste accessible') POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'X') -Tests @( (T-Statut 200) )

# ---------- E. LE RECU NUMERIQUE ----------
$lot += Req 'E. Recu numerique' (Titre 'Le recu de 100 USD de X, sans connexion') POST '/api/v1/public/portail/recus/{{recuMinervalId}}' -SansAuth -Corps (Ident 'X') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Le recu, sa mention, son etat valide' "pm.expect(j.numero).to.eql(pm.environment.get('recuMinervalNumero')); pm.expect(j.mention).to.eql('COPIE NUMÉRIQUE'); pm.expect(j.etat).to.eql('VALIDE'); pm.expect(j.remplace).to.eql(null); pm.expect(j.remplacePar).to.eql(null); pm.expect(j.motifAnnulation).to.eql(null);"),
        (T-Verif 'Le contenu du recu (donnees a afficher), pour letudiant et le montant' "pm.expect(j.contenu.paiement.montant).to.eql('100.00'); pm.expect(j.contenu.etudiant.matricule).to.eql(pm.environment.get('matriculeX'));"),
        (T-Verif 'Un code de verification de 16 caracteres' "pm.expect(j.verification.code.length).to.eql(16); pm.expect(j.photo).to.eql(null); pm.expect(j.institut.nom).to.be.a('string'); pm.expect(j.institut).to.have.property('logoUrl');"),
        "if (j) { pm.environment.set('codeAncien', j.verification.code); }"
    )
$lot += Req 'E. Recu numerique' (Titre 'Le recu dun AUTRE etudiant = 404') POST '/api/v1/public/portail/recus/{{recuAutreId}}' -SansAuth -Corps (Ident 'X') -Tests @( (T-Statut 404) )
$lot += Req 'E. Recu numerique' (Titre 'Mauvaises identifiants = 401') POST '/api/v1/public/portail/recus/{{recuMinervalId}}' -SansAuth -Corps (Ident 'X' '2005-04-21') -Tests @( (T-Statut 401) )
$lot += Req 'E. Recu numerique' (Titre 'Identifiant de recu mal forme = 400') POST '/api/v1/public/portail/recus/pas-un-uuid' -SansAuth -Corps (Ident 'X') -Tests @( (T-Statut 400) )

# ---------- F. LA VERIFICATION PUBLIQUE ----------
$lot += Req 'F. Verification publique' (Titre 'Verifier le recu avec son code : authentique') GET '/api/v1/public/verification/{{recuMinervalNumero}}?c={{codeAncien}}' -SansAuth `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Authentique, valide, montant et frais' "pm.expect(j.authentique).to.eql(true); pm.expect(j.numero).to.eql(pm.environment.get('recuMinervalNumero')); pm.expect(j.etat).to.eql('VALIDE'); pm.expect(j.montant).to.eql('100.00'); pm.expect(j.devise).to.eql('USD'); pm.expect(j.frais).to.be.a('string'); pm.expect(j.institut.nom).to.be.a('string'); pm.expect(j.remplacePar).to.eql(null);"),
        (T-Verif 'Identite MASQUEE : matricule partiel et initiales seulement' "var m = pm.environment.get('matriculeX'); pm.expect(j.etudiant.matricule).to.eql(m.slice(0, -2) + '**'); pm.expect(j.etudiant.initiales).to.match(/^([A-Z0-9]\.)+/); pm.expect(Object.keys(j.etudiant).sort()).to.eql(['initiales', 'matricule']); pm.expect(JSON.stringify(j)).to.not.include('Postman');"),
        (T-Verif 'Page publique : mise en memoire de 30 secondes autorisee' "pm.expect(pm.response.headers.get('Cache-Control')).to.include('public');")
    )
$lot += Req 'F. Verification publique' (Titre 'Un code FAUX = 404') GET '/api/v1/public/verification/{{recuMinervalNumero}}?c=AAAAAAAAAAAAAAAA' -SansAuth `
    -Tests @( (T-Statut 404), "if (j) { pm.environment.set('msgVerif', j.message); }" )
$lot += Req 'F. Verification publique' (Titre 'Un AUTRE numero avec ce code = 404, meme message') GET '/api/v1/public/verification/R-DM26-999999?c={{codeAncien}}' -SansAuth `
    -Tests @( (T-Statut 404), (T-Verif 'Meme message' "pm.expect(j.message).to.eql(pm.environment.get('msgVerif'));") )
$lot += Req 'F. Verification publique' (Titre 'Un numero mal ecrit = 404, meme message') GET '/api/v1/public/verification/ABC?c={{codeAncien}}' -SansAuth `
    -Tests @( (T-Statut 404), (T-Verif 'Meme message' "pm.expect(j.message).to.eql(pm.environment.get('msgVerif'));") )
$lot += Req 'F. Verification publique' (Titre 'Sans code = 400') GET '/api/v1/public/verification/{{recuMinervalNumero}}' -SansAuth -Tests @( (T-Statut 400) )
$lot += Req 'F. Verification publique' (Titre 'Un code de mauvaise longueur = 400') GET '/api/v1/public/verification/{{recuMinervalNumero}}?c=court' -SansAuth -Tests @( (T-Statut 400) )

# ---------- G. LA CORRECTION : LE PORTAIL SUIT LE RECU ----------
$lot += Req 'G. Apres une correction' (Titre 'Le Super Admin corrige le minerval : 100 devient 150') POST '/api/v1/corrections/directe' `
    -Avant (Restaurer 'sa') -Entetes $hDemo `
    -Corps @{ paiementId = '{{pMinervalId}}'; motif = 'MONTANT'; commentaire = 'Montant reellement verse : 150 USD, confirme par le caissier'; remplacement = @{ montant = 150 } } `
    -Tests @(
        (T-Statut 201),
        "if (j) { pm.environment.set('recuNouveauId', j.resultat.nouveauRecu.id); pm.environment.set('recuNouveauNumero', j.resultat.nouveauRecu.numero); }"
    )
$lot += Req 'G. Apres une correction' (Titre 'La situation de X : 150 payes, le paiement de 100 a disparu de la liste') POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'X') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Minerval : 150 payes, reste 150' ($trouver + " var m = f('MINERVAL'); pm.expect(m.paye).to.eql('150.00'); pm.expect(m.reste).to.eql('150.00');")),
        (T-Verif 'Deux paiements valides : 50 et 150, avec le nouveau recu' "pm.expect(j.paiements.length).to.eql(2); var p = j.paiements.filter(function (x) { return x.montant === '150.00'; })[0]; pm.expect(p.recu.numero).to.eql(pm.environment.get('recuNouveauNumero')); pm.expect(j.paiements.some(function (x) { return x.montant === '100.00'; })).to.eql(false);")
    )
$lot += Req 'G. Apres une correction' (Titre 'LANCIEN recu : remplace par le nouveau, motif de la correction') POST '/api/v1/public/portail/recus/{{recuMinervalId}}' -SansAuth -Corps (Ident 'X') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Etat REMPLACE, lien vers le nouveau recu, motif' "pm.expect(j.etat).to.eql('REMPLACE'); pm.expect(j.remplacePar).to.eql(pm.environment.get('recuNouveauNumero')); pm.expect(j.remplace).to.eql(null); pm.expect(j.motifAnnulation).to.include('Correction');")
    )
$lot += Req 'G. Apres une correction' (Titre 'Verification publique de lANCIEN recu : remplace par R-...') GET '/api/v1/public/verification/{{recuMinervalNumero}}?c={{codeAncien}}' -SansAuth `
    -Tests @( (T-Statut 200), (T-Verif 'Etat REMPLACE et numero du remplacant' "pm.expect(j.etat).to.eql('REMPLACE'); pm.expect(j.remplacePar).to.eql(pm.environment.get('recuNouveauNumero')); pm.expect(j.montant).to.eql('100.00');") )
$lot += Req 'G. Apres une correction' (Titre 'Le NOUVEAU recu : valide, il remplace lancien') POST '/api/v1/public/portail/recus/{{recuNouveauId}}' -SansAuth -Corps (Ident 'X') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Valide, il remplace lancien, 150 USD' "pm.expect(j.etat).to.eql('VALIDE'); pm.expect(j.remplace).to.eql(pm.environment.get('recuMinervalNumero')); pm.expect(j.remplacePar).to.eql(null); pm.expect(j.contenu.paiement.montant).to.eql('150.00');"),
        "if (j) { pm.environment.set('codeNouveau', j.verification.code); }"
    )
$lot += Req 'G. Apres une correction' (Titre 'Verification publique du NOUVEAU recu') GET '/api/v1/public/verification/{{recuNouveauNumero}}?c={{codeNouveau}}' -SansAuth `
    -Tests @( (T-Statut 200), (T-Verif 'Valide, il remplace lancien' "pm.expect(j.etat).to.eql('VALIDE'); pm.expect(j.remplace).to.eql(pm.environment.get('recuMinervalNumero')); pm.expect(j.montant).to.eql('150.00');") )

# ---------- H. L'ESPACE ETUDIANT CONNECTE : LA PHOTO DE PROFIL EST OBLIGATOIRE ----------
$lot += Req 'H. Espace connecte' (Titre 'Connexion de X (matricule + date de naissance)') POST '/api/v1/auth/connexion-etudiant' -SansAuth `
    -Corps @{ matricule = '{{matriculeX}}'; dateNaissance = $naiss } `
    -Tests @(
        (T-Statut 200),
        "if (j) { pm.environment.set('etudiantToken', j.jetonAcces); pm.environment.set('etudiantExpire', String(Date.now() + j.expireDansSecondes * 1000)); }"
    )
$lot += Req 'H. Espace connecte' (Titre 'SANS photo de profil : pas de finances = 403 PHOTO_REQUISE') GET '/api/v1/etudiant/finances' `
    -Avant (Restaurer 'etudiant') `
    -Tests @( (T-Statut 403), (T-Verif 'Le code PHOTO_REQUISE : le front affiche lecran de la photo' "pm.expect(j.code).to.eql('PHOTO_REQUISE'); pm.expect(j.message).to.include('photo');") )
$lot += Req 'H. Espace connecte' (Titre 'SANS photo : pas de recu non plus = 403 PHOTO_REQUISE') GET '/api/v1/etudiant/recus/{{recuNouveauId}}' `
    -Tests @( (T-Statut 403), (T-Verif 'PHOTO_REQUISE' "pm.expect(j.code).to.eql('PHOTO_REQUISE');") )
$lot += Req 'H. Espace connecte' (Titre 'Letudiant envoie sa photo de profil') PUT '/api/v1/etudiant/profil/photo' `
    -Fichier @{ champ = 'fichier'; chemin = 'fichiers-test/photo-test.png' } `
    -Tests @( (T-Statut 200) )
$lot += Req 'H. Espace connecte' (Titre 'AVEC la photo : mes finances, les memes chiffres que le portail public') GET '/api/v1/etudiant/finances' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Pas de mise en memoire, minerval a 150, ma photo et le logo' ($trouver + " pm.expect(pm.response.headers.get('Cache-Control')).to.include('no-store'); var m = f('MINERVAL'); pm.expect(m.paye).to.eql('150.00'); pm.expect(m.reste).to.eql('150.00'); pm.expect(j.etudiant.matricule).to.eql(pm.environment.get('matriculeX')); pm.expect(j.etudiant.photoManquante).to.eql(false); pm.expect(j.etudiant.photoUrl).to.include('/s--'); pm.expect(j.etudiant.photoMiniatureUrl).to.be.a('string'); pm.expect(j.institut).to.have.property('logoUrl');"))
    )
$lot += Req 'H. Espace connecte' (Titre 'Mes finances pour une annee choisie') GET '/api/v1/etudiant/finances?anneeId={{anneeXId}}' `
    -Tests @( (T-Statut 200), (T-Verif 'La bonne annee' "pm.expect(String(j.annee.anneeId)).to.eql(pm.environment.get('anneeXId'));") )
$lot += Req 'H. Espace connecte' (Titre 'Une annee qui nest pas la mienne = 404') GET '/api/v1/etudiant/finances?anneeId=999999' -Tests @( (T-Statut 404) )
$lot += Req 'H. Espace connecte' (Titre 'Mon recu numerique, avec le logo et ma photo') GET '/api/v1/etudiant/recus/{{recuNouveauId}}' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Valide, 150 USD' "pm.expect(j.etat).to.eql('VALIDE'); pm.expect(j.numero).to.eql(pm.environment.get('recuNouveauNumero')); pm.expect(j.contenu.paiement.montant).to.eql('150.00');"),
        (T-Verif 'Le logo de linstitut et ma photo (adresses signees)' "pm.expect(j.institut.nom).to.be.a('string'); pm.expect(j.photo.url).to.include('/s--'); pm.expect(j.photo.miniature).to.be.a('string');")
    )
$lot += Req 'H. Espace connecte' (Titre 'Le recu dun autre etudiant = 404') GET '/api/v1/etudiant/recus/{{recuAutreId}}' -Tests @( (T-Statut 404) )
$lot += Req 'H. Espace connecte' (Titre 'Le personnel ne passe pas par lespace etudiant = 403') GET '/api/v1/etudiant/finances' -Avant (Restaurer 'sgac') `
    -Tests @( (T-Statut 403), (T-Verif 'Ce nest PAS un refus pour photo manquante' "pm.expect(j.code).to.eql(undefined);") )
$lot += Req 'H. Espace connecte' (Titre 'Sans jeton = 401') GET '/api/v1/etudiant/finances' -SansAuth -Tests @( (T-Statut 401) )
$lot += Req 'H. Espace connecte' (Titre 'Le portail PUBLIC montre maintenant la photo et ne signale plus de manque') POST '/api/v1/public/portail/situation' -SansAuth -Corps (Ident 'X') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Photo presente, adresse signee, miniature' "pm.expect(j.etudiant.photoManquante).to.eql(false); pm.expect(j.etudiant.photoUrl).to.include('/s--'); pm.expect(j.etudiant.photoMiniatureUrl).to.be.a('string');")
    )
$lot += Req 'H. Espace connecte' (Titre 'Le recu numerique PUBLIC porte aussi la photo') POST '/api/v1/public/portail/recus/{{recuNouveauId}}' -SansAuth -Corps (Ident 'X') `
    -Tests @( (T-Statut 200), (T-Verif 'Photo et logo' "pm.expect(j.photo.url).to.include('/s--'); pm.expect(j.institut.nom).to.be.a('string');") )
$lot += Req 'H. Espace connecte' (Titre 'La verification publique reste SANS photo') GET '/api/v1/public/verification/{{recuNouveauNumero}}?c={{codeNouveau}}' -SansAuth `
    -Tests @( (T-Statut 200), (T-Verif 'Aucune image dans cette page ouverte a tous' "pm.expect(JSON.stringify(j)).to.not.include('cloudinary'); pm.expect(JSON.stringify(j)).to.not.include('photo');") )
Write-Host ("Requetes dans la collection : {0}" -f $lot.Count) -ForegroundColor Cyan
Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B9a (portail etudiant)' -Requetes $lot -Sortie 'postman/B9a-Portail.postman_collection.json'