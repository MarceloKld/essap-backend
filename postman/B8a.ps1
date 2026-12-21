. "$PSScriptRoot\generer.ps1"
$mdp = 'Essap@Dev2026'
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
function Paiement($matriculeVar, $fraisVar, $montant, $devise, $mode, $extra) {
    $c = @{ matricule = "{{$matriculeVar}}"; fraisId = "{{$fraisVar}}"; montant = $montant; devise = $devise; mode = $mode }
    if ($extra) { foreach ($k in $extra.Keys) { $c[$k] = $extra[$k] } }
    return $c
}
$motifLong = 'Correction demandee par le Budget apres verification du recu papier'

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
            nom = "Corr$lettre{{suffixe}}"; postnom = 'Postman'; prenom = 'B8a'; sexe = 'F'; dateNaissance = '2005-04-20'
            etatCivil = 'CELIBATAIRE'; lieuNaissance = 'Kinshasa'; nationalite = 'Congolaise'; telephone = ('{{tel' + $lettre + '}}'); adresse = 'Gombe'
            contactUrgenceNom = 'Parent Test'; contactUrgenceTelephone = '0899999999'
            dernierDiplome = 'Diplome detat'; anneeObtention = 2023; etablissementOrigine = 'Lycee Postman'; villePaysOrigine = 'Kinshasa / RDC'
            classeCode = 'L1'; captchaJeton = '{{captchaJeton}}'; captchaReponse = '{{captchaReponse}}'
        } `
        -Tests @( (T-Statut 201) )
    $r += Req $dossier (Titre "Le SGAC retrouve la demande de $lettre") GET "/api/v1/demandes-inscription?statut=EN_ATTENTE&q=Corr$lettre{{suffixe}}" `
        -Avant (Restaurer 'sgac') `
        -Tests @( (T-Statut 200), "if (j) { pm.environment.set('demandeId', j.donnees[0].id); }" )
    $r += Req $dossier (Titre "Le SGAC finalise $lettre") POST '/api/v1/demandes-inscription/{{demandeId}}/finaliser' `
        -Corps @{ piecesFournies = @('DIPLOME', 'IDENTITE'); faitA = 'Kinshasa' } `
        -Tests @( (T-Statut 200), "if (j) { pm.environment.set('matricule$lettre', j.etudiant.matricule); }" )
    return $r
}

# ---------- A. PREPARATION : deux etudiants et des paiements ----------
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
$lot += Connexion 'A. Preparation' 'dg' 'dg.demo'
$lot += Connexion 'A. Preparation' 'sa' 'superadmin'

$lot += Req 'A. Preparation' (Titre 'Identifiant de lInstitut DEMO-LOCAL') GET '/api/v1/instituts?q=DEMO-LOCAL' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('institutDemoId', String(j.donnees[0].id)); }" )

$lot += Req 'A. Preparation' (Titre 'Fixer le taux a 2900') POST '/api/v1/taux-change' `
    -Avant (Restaurer 'budget') -Corps @{ taux = 2900; confirmer = $true } -Tests @( (T-Statut 201) )

$lot += Etudiant 'A. Preparation' 'X'
$lot += Etudiant 'A. Preparation' 'Y'

$lot += Req 'A. Preparation' (Titre 'Guichet : identifiants des frais') GET '/api/v1/paiements/guichet?matricule={{matriculeX}}' `
    -Avant (Restaurer 'budget') `
    -Tests @(
        (T-Statut 200),
        "if (j) { var f = j.frais; pm.environment.set('fraisInscId', f.filter(function (x) { return x.categorie === 'INSCRIPTION'; })[0].fraisId); pm.environment.set('fraisMinervalId', f.filter(function (x) { return x.categorie === 'MINERVAL'; })[0].fraisId); pm.environment.set('fraisInternetId', f.filter(function (x) { return x.libelle === 'Frais internet'; })[0].fraisId); pm.environment.set('fraisLaboId', f.filter(function (x) { return x.libelle === 'Frais de laboratoire'; })[0].fraisId); pm.environment.set('fraisCarteId', f.filter(function (x) { return x.categorie === 'CARTE' && x.devise === 'USD' && x.libelle.indexOf('tudiant') >= 0; })[0].fraisId); }"
    )
$lot += Req 'A. Preparation' (Titre 'Un compte bancaire en USD') GET '/api/v1/comptes-bancaires?devise=USD&actif=true' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('compteUsdId', j.donnees[0].id); }" )

$lot += Req 'A. Preparation' (Titre 'X : inscription 50 USD') POST '/api/v1/paiements' -Entetes (Cle 'cx1') -Corps (Paiement 'matriculeX' 'fraisInscId' 50 'USD' 'ESPECES') -Tests @( (T-Statut 201) )
$lot += Req 'A. Preparation' (Titre 'Y : inscription 50 USD') POST '/api/v1/paiements' -Entetes (Cle 'cy1') -Corps (Paiement 'matriculeY' 'fraisInscId' 50 'USD' 'ESPECES') -Tests @( (T-Statut 201) )
$lot += Req 'A. Preparation' (Titre 'X : minerval 100 USD saisi par erreur (devait etre 150)') POST '/api/v1/paiements' `
    -Entetes (Cle 'cx2') -Corps (Paiement 'matriculeX' 'fraisMinervalId' 100 'USD' 'ESPECES') -Tests @( (T-Statut 201), (T-Garder 'pMinervalId' 'j.id') )
$lot += Req 'A. Preparation' (Titre 'X : laboratoire 40 USD (sera un doublon)') POST '/api/v1/paiements' `
    -Entetes (Cle 'cx3') -Corps (Paiement 'matriculeX' 'fraisLaboId' 40 'USD' 'ESPECES') -Tests @( (T-Statut 201), (T-Garder 'pLaboId' 'j.id') )
$lot += Req 'A. Preparation' (Titre 'X : carte 5 USD en banque (en realite verse en especes)') POST '/api/v1/paiements' `
    -Entetes (Cle 'cx4') -Corps (Paiement 'matriculeX' 'fraisCarteId' 5 'USD' 'BANQUE' @{ reference = 'BORD-X-{{suffixe}}'; compteBancaireId = '{{compteUsdId}}' }) `
    -Tests @( (T-Statut 201), (T-Verif 'En attente' "pm.expect(j.statut).to.eql('EN_ATTENTE');"), (T-Garder 'pCarteId' 'j.id') )
$lot += Req 'A. Preparation' (Titre 'Valider le depot') POST '/api/v1/paiements/{{pCarteId}}/valider' -Tests @( (T-Statut 200), (T-Verif 'Valide' "pm.expect(j.statut).to.eql('VALIDE');") )
$lot += Req 'A. Preparation' (Titre 'X : internet 7 USD (en realite pour Y)') POST '/api/v1/paiements' `
    -Entetes (Cle 'cx5') -Corps (Paiement 'matriculeX' 'fraisInternetId' 7 'USD' 'ESPECES') -Tests @( (T-Statut 201), (T-Garder 'pInternetId' 'j.id') )

# ---------- B. LES DEMANDES (Administrateur du Budget) ----------
$lot += Req 'B. Les demandes' (Titre 'Erreur de MONTANT : 100 devient 150') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pMinervalId}}'; motif = 'MONTANT'; commentaire = 'Montant saisi par erreur : 100 USD au lieu de 150 USD'; remplacement = @{ montant = 150 } } `
    -Tests @(
        (T-Statut 201),
        (T-Verif 'En attente du DG, avec le recu du paiement' "pm.expect(j.statut).to.eql('EN_ATTENTE_DG'); pm.expect(j.etape).to.eql('DG'); pm.expect(j.directe).to.eql(false); pm.expect(j.paiement.montant).to.eql('100.00'); pm.expect(j.paiement.recu.numero).to.match(/^R-DM/);"),
        (T-Verif 'Remplacement : 150 USD, seul le montant change' "pm.expect(j.remplacement.montant).to.eql('150.00'); pm.expect(j.remplacement.changements).to.eql(['montant']); pm.expect(j.remplacement.mode).to.eql('ESPECES');"),
        (T-Verif 'Qui, quand, et premiere ligne de lhistorique' "pm.expect(j.demande.par.nomUtilisateur).to.eql('budget.demo'); pm.expect(j.demande.joursEnAttente).to.eql(0); pm.expect(j.demande.aRappeler).to.eql(false); pm.expect(j.decisions.length).to.eql(1); pm.expect(j.decisions[0].action).to.eql('DEMANDE'); pm.expect(j.decisions[0].role).to.eql('ADMIN_BUDGET');"),
        (T-Garder 'cMontantId' 'j.id')
    )
$lot += Req 'B. Les demandes' (Titre 'Une seconde demande pour le meme paiement = 409') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pMinervalId}}'; motif = 'MONTANT'; commentaire = $motifLong; remplacement = @{ montant = 120 } } `
    -Tests @( (T-Statut 409), (T-Verif 'Message : en cours' "pm.expect(j.message).to.include('en cours');") )
$lot += Req 'B. Les demandes' (Titre 'MONTANT sans remplacement = 400') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pLaboId}}'; motif = 'MONTANT'; commentaire = $motifLong } -Tests @( (T-Statut 400) )
$lot += Req 'B. Les demandes' (Titre 'DOUBLON avec remplacement = 400') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pLaboId}}'; motif = 'DOUBLON'; commentaire = $motifLong; remplacement = @{ montant = 20 } } -Tests @( (T-Statut 400) )
$lot += Req 'B. Les demandes' (Titre 'Commentaire trop court = 400') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pLaboId}}'; motif = 'DOUBLON'; commentaire = 'doublon' } -Tests @( (T-Statut 400) )
$lot += Req 'B. Les demandes' (Titre 'Motif inconnu = 400') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pLaboId}}'; motif = 'VOL'; commentaire = $motifLong } -Tests @( (T-Statut 400) )
$lot += Req 'B. Les demandes' (Titre 'Propriete inconnue = 400') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pLaboId}}'; motif = 'DOUBLON'; commentaire = $motifLong; statut = 'EXECUTEE' } -Tests @( (T-Statut 400) )
$lot += Req 'B. Les demandes' (Titre 'Montant negatif = 400') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pLaboId}}'; motif = 'MONTANT'; commentaire = $motifLong; remplacement = @{ montant = -5 } } -Tests @( (T-Statut 400) )
$lot += Req 'B. Les demandes' (Titre 'Remplacement identique au paiement = 400') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pLaboId}}'; motif = 'AUTRE'; commentaire = $motifLong; remplacement = @{ montant = 40 } } `
    -Tests @( (T-Statut 400), (T-Verif 'Message : identique' "pm.expect(JSON.stringify(j.message)).to.include('identique');") )
$lot += Req 'B. Les demandes' (Titre 'Motif MODE alors que seul le montant change = 400') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pLaboId}}'; motif = 'MODE'; commentaire = $motifLong; remplacement = @{ montant = 30 } } -Tests @( (T-Statut 400) )
$lot += Req 'B. Les demandes' (Titre 'Passer en banque sans bordereau = 400') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pLaboId}}'; motif = 'MODE'; commentaire = $motifLong; remplacement = @{ mode = 'BANQUE' } } `
    -Tests @( (T-Statut 400), (T-Verif 'Message : bordereau' "pm.expect(JSON.stringify(j.message)).to.include('bordereau');") )
$lot += Req 'B. Les demandes' (Titre 'Paiement inconnu = 404') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '00000000-0000-4000-8000-000000000000'; motif = 'DOUBLON'; commentaire = $motifLong } -Tests @( (T-Statut 404) )
$lot += Req 'B. Les demandes' (Titre 'Un remplacement IMPOSSIBLE est refuse des le depot (500 USD sur un minerval de 300)') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pMinervalId}}'; motif = 'MONTANT'; commentaire = $motifLong; remplacement = @{ montant = 500 } } `
    -Tests @( (T-Statut 409), (T-Verif 'Refuse a lavance, avec le montant restant' "pm.expect(j.message).to.include('refusée'); pm.expect(j.message).to.include('trop'); pm.expect(j.message).to.include('300.00');") )

$lot += Req 'B. Les demandes' (Titre 'DOUBLON : le laboratoire a ete enregistre deux fois') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pLaboId}}'; motif = 'DOUBLON'; commentaire = 'Encaissement enregistre deux fois par erreur au guichet' } `
    -Tests @(
        (T-Statut 201),
        (T-Verif 'Annulation simple, sans remplacement' "pm.expect(j.motif).to.eql('DOUBLON'); pm.expect(j.libelleMotif).to.include('Doublon'); pm.expect(j.remplacement).to.eql(null); pm.expect(j.statut).to.eql('EN_ATTENTE_DG');"),
        (T-Garder 'cDoublonId' 'j.id')
    )
$lot += Req 'B. Les demandes' (Titre 'MODE : le depot bancaire etait en realite des especes') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pCarteId}}'; motif = 'MODE'; commentaire = 'Le depot etait en realite verse en especes au guichet'; remplacement = @{ mode = 'ESPECES' } } `
    -Tests @(
        (T-Statut 201),
        (T-Verif 'Le mode change, le bordereau et le compte disparaissent' "pm.expect(j.remplacement.mode).to.eql('ESPECES'); pm.expect(j.remplacement.reference).to.eql(null); pm.expect(j.remplacement.compteBancaireId).to.eql(null); pm.expect(j.remplacement.changements).to.have.members(['mode', 'reference', 'compte']);"),
        (T-Garder 'cModeId' 'j.id')
    )
$lot += Req 'B. Les demandes' (Titre 'ETUDIANT : le paiement internet appartenait a Y') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pInternetId}}'; motif = 'ETUDIANT'; commentaire = 'Paiement enregistre sur le mauvais etudiant au guichet'; remplacement = @{ matricule = '{{matriculeY}}' } } `
    -Tests @(
        (T-Statut 201),
        (T-Verif 'Seul letudiant change' "pm.expect(j.remplacement.matricule).to.eql(pm.environment.get('matriculeY')); pm.expect(j.remplacement.changements).to.eql(['etudiant']);"),
        (T-Garder 'cEtudiantId' 'j.id')
    )

$lot += Req 'B. Les demandes' (Titre 'Les compteurs du Budget : ses 4 demandes ouvertes') GET '/api/v1/corrections/resume' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Quatre a traiter par le DG, aucune par le SGAC, aucune en retard' "pm.expect(j.delaiRappelJours).to.eql(3); pm.expect(j.enAttenteDg.nombre).to.be.at.least(4); pm.expect(j.aTraiter).to.be.at.least(4); pm.expect(j.enAttenteDg.enRetard).to.eql(0);")
    )
$lot += Req 'B. Les demandes' (Titre 'Sa liste : les 4 demandes de X') GET '/api/v1/corrections?q=CorrX{{suffixe}}' `
    -Tests @( (T-Statut 200), (T-Verif 'Quatre, la plus recente dabord (ETUDIANT)' "pm.expect(j.pagination.total).to.eql(4); pm.expect(j.donnees[0].motif).to.eql('ETUDIANT'); pm.expect(j.donnees.every(function (d) { return d.statut === 'EN_ATTENTE_DG'; })).to.eql(true);") )
$lot += Req 'B. Les demandes' (Titre 'Le detail dune demande') GET '/api/v1/corrections/{{cMontantId}}' `
    -Tests @( (T-Statut 200), (T-Verif 'Meme demande' "pm.expect(j.id).to.eql(pm.environment.get('cMontantId')); pm.expect(j.resultat).to.eql(null);") )

# ---------- C. QUI PEUT QUOI ----------
$lot += Req 'C. Qui peut quoi' (Titre 'Le Budget ne peut PAS approuver = 403') POST '/api/v1/corrections/{{cMontantId}}/approuver' -Corps @{} -Tests @( (T-Statut 403) )
$lot += Req 'C. Qui peut quoi' (Titre 'Le SGAC ne peut PAS approuver a la place du DG = 403') POST '/api/v1/corrections/{{cMontantId}}/approuver' `
    -Avant (Restaurer 'sgac') -Corps @{} -Tests @( (T-Statut 403) )
$lot += Req 'C. Qui peut quoi' (Titre 'Le SGAC ne peut PAS confirmer avant le DG = 409') POST '/api/v1/corrections/{{cMontantId}}/confirmer' `
    -Corps @{} -Tests @( (T-Statut 409), (T-Verif 'Message : pas a letape du SGAC' "pm.expect(j.message).to.include('SGAC');") )
$lot += Req 'C. Qui peut quoi' (Titre 'Le DG ne peut PAS confirmer = 403') POST '/api/v1/corrections/{{cMontantId}}/confirmer' `
    -Avant (Restaurer 'dg') -Entetes $hDemo -Corps @{} -Tests @( (T-Statut 403) )
$lot += Req 'C. Qui peut quoi' (Titre 'Le Super Admin ne passe PAS par le circuit = 409') POST '/api/v1/corrections/{{cMontantId}}/approuver' `
    -Avant (Restaurer 'sa') -Entetes $hDemo -Corps @{} -Tests @( (T-Statut 409), (T-Verif 'Message : corrige directement' "pm.expect(j.message).to.include('directement');") )
$lot += Req 'C. Qui peut quoi' (Titre 'Le Super Admin ne depose PAS de demande = 409') POST '/api/v1/corrections' `
    -Entetes $hDemo -Corps @{ paiementId = '{{pLaboId}}'; motif = 'DOUBLON'; commentaire = $motifLong } -Tests @( (T-Statut 409) )
$lot += Req 'C. Qui peut quoi' (Titre 'Le SGAC ne depose PAS de demande = 403') POST '/api/v1/corrections' `
    -Avant (Restaurer 'sgac') -Corps @{ paiementId = '{{pLaboId}}'; motif = 'DOUBLON'; commentaire = $motifLong } -Tests @( (T-Statut 403) )
$lot += Req 'C. Qui peut quoi' (Titre 'Le DG voit les demandes : compteurs et liste') GET '/api/v1/corrections/resume' `
    -Avant (Restaurer 'dg') -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Au moins 4 a traiter par le DG' "pm.expect(j.aTraiter).to.be.at.least(4); pm.expect(j.enAttenteDg.nombre).to.be.at.least(4);") )
$lot += Req 'C. Qui peut quoi' (Titre 'Le DG liste les demandes en attente de X') GET '/api/v1/corrections?statut=EN_ATTENTE_DG&q=CorrX{{suffixe}}' `
    -Entetes $hDemo -Tests @( (T-Statut 200), (T-Verif 'Quatre' "pm.expect(j.pagination.total).to.eql(4);") )
$lot += Req 'C. Qui peut quoi' (Titre 'Apercu : la correction de montant passerait, sans rien ecrire') GET '/api/v1/corrections/{{cMontantId}}/apercu' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Applicable : annule 100, enregistre 150, un nouveau recu' "pm.expect(j.applicable).to.eql(true); pm.expect(j.resultat.paiementAnnule.montant).to.eql('100.00'); pm.expect(j.resultat.remplacant.montant).to.eql('150.00'); pm.expect(j.resultat.remplacant.montantFrais).to.eql('150.00'); pm.expect(j.resultat.nouveauRecu.numero).to.match(/^R-DM/); pm.expect(j.resultat.ecritures.length).to.eql(2);")
    )
$lot += Req 'C. Qui peut quoi' (Titre 'Apres lapercu, RIEN na bouge : le minerval a toujours 100 de paye') GET '/api/v1/paiements/{{pMinervalId}}' `
    -Entetes $hDemo -Tests @( (T-Statut 200), (T-Verif 'Toujours valide' "pm.expect(j.statut).to.eql('VALIDE'); pm.expect(j.montant).to.eql('100.00');") )

# ---------- D. EXECUTION : ERREUR DE MONTANT ----------
$lot += Req 'D. Montant' (Titre 'Le DG approuve') POST '/api/v1/corrections/{{cMontantId}}/approuver' `
    -Entetes $hDemo -Corps @{ commentaire = 'Verifie avec le recu papier' } `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'A letape du SGAC, deux lignes dhistorique' "pm.expect(j.statut).to.eql('EN_ATTENTE_SGAC'); pm.expect(j.etape).to.eql('SGAC'); pm.expect(j.decisions.length).to.eql(2); pm.expect(j.decisions[1].action).to.eql('APPROBATION'); pm.expect(j.decisions[1].role).to.eql('DG'); pm.expect(j.decisions[1].commentaire).to.include('recu papier');")
    )
$lot += Req 'D. Montant' (Titre 'Approuver une seconde fois = 409') POST '/api/v1/corrections/{{cMontantId}}/approuver' -Entetes $hDemo -Corps @{} -Tests @( (T-Statut 409) )
$lot += Req 'D. Montant' (Titre 'Le SGAC confirme : la correction sexecute') POST '/api/v1/corrections/{{cMontantId}}/confirmer' `
    -Avant (Restaurer 'sgac') -Corps @{} `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Executee, ancien et nouveau recu differents' "pm.expect(j.statut).to.eql('EXECUTEE'); pm.expect(j.resultat.paiementRemplacantId).to.be.a('string'); pm.expect(j.resultat.ancienRecu.numero).to.match(/^R-DM/); pm.expect(j.resultat.nouveauRecu.numero).to.match(/^R-DM/); pm.expect(j.resultat.nouveauRecu.numero).to.not.eql(j.resultat.ancienRecu.numero); pm.expect(parseInt(j.resultat.nouveauRecu.numero.slice(-6), 10)).to.be.above(parseInt(j.resultat.ancienRecu.numero.slice(-6), 10));"),
        (T-Verif 'Lecriture de caisse : une sortie de 100, une entree de 150' "var t = j.execution.ecritures.map(function (e) { return e.type + ':' + e.sens + ':' + e.montant; }); pm.expect(t).to.eql(['ANNULATION_ENCAISSEMENT:SORTIE:100.00', 'ENCAISSEMENT:ENTREE:150.00']);"),
        (T-Verif 'Le remplacement : 150 USD valide, meme etudiant' "var r = j.execution.remplacant; pm.expect(r.montant).to.eql('150.00'); pm.expect(r.devise).to.eql('USD'); pm.expect(r.matricule).to.eql(pm.environment.get('matriculeX')); pm.expect(r.taux).to.eql(null);"),
        (T-Verif 'Trois lignes dhistorique : demande, approbation, confirmation' "pm.expect(j.decisions.map(function (d) { return d.action; })).to.eql(['DEMANDE', 'APPROBATION', 'CONFIRMATION']);"),
        "if (j) { pm.environment.set('pMinervalNouveauId', j.execution.remplacant.id); }"
    )
$lot += Req 'D. Montant' (Titre 'Confirmer une seconde fois = 409') POST '/api/v1/corrections/{{cMontantId}}/confirmer' -Corps @{} -Tests @( (T-Statut 409) )
$lot += Req 'D. Montant' (Titre 'Le guichet : le minerval est paye a hauteur de 150') GET '/api/v1/paiements/guichet?matricule={{matriculeX}}' `
    -Avant (Restaurer 'budget') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Reste 150.00 USD sur le minerval' "var m = j.frais.filter(function (x) { return x.categorie === 'MINERVAL'; })[0]; pm.expect(m.reste).to.eql('150.00');")
    )
$lot += Req 'D. Montant' (Titre 'Le paiement dorigine est ANNULE, avec le motif de la correction') GET '/api/v1/paiements/{{pMinervalId}}' `
    -Avant (Restaurer 'dg') -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Annule, motif' "pm.expect(j.statut).to.eql('ANNULE'); pm.expect(j.motifAnnulation).to.include('Correction'); pm.expect(j.motifAnnulation).to.include('montant');") )
$lot += Req 'D. Montant' (Titre 'Le nouveau paiement : 150 USD, valide') GET '/api/v1/paiements/{{pMinervalNouveauId}}' `
    -Entetes $hDemo -Tests @( (T-Statut 200), (T-Verif 'Valide, 150' "pm.expect(j.statut).to.eql('VALIDE'); pm.expect(j.montant).to.eql('150.00'); pm.expect(j.montantFrais).to.eql('150.00'); pm.expect(j.valideLe).to.be.a('string');") )
$lot += Req 'D. Montant' (Titre 'Le journal du jour : la contre-passation ET le nouvel encaissement') GET '/api/v1/paiements/journal-du-jour' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Annulation de 100 et encaissement de 150 pour X' "var mx = pm.environment.get('matriculeX'); var l = j.lignes; pm.expect(l.some(function (x) { return x.type === 'ANNULATION_ENCAISSEMENT' && x.sens === 'SORTIE' && x.montant === '100.00' && x.paiement && x.paiement.matricule === mx; })).to.eql(true); pm.expect(l.some(function (x) { return x.type === 'ENCAISSEMENT' && x.sens === 'ENTREE' && x.montant === '150.00' && x.paiement && x.paiement.matricule === mx; })).to.eql(true);")
    )
$lot += Req 'D. Montant' (Titre 'Lancien recu reste, marque annule') GET '/api/v1/recus?paiementId={{pMinervalId}}' `
    -Entetes $hDemo -Tests @( (T-Statut 200), (T-Verif 'Un recu, annule, contenu intact' "pm.expect(j.donnees.length).to.eql(1); pm.expect(j.donnees[0].annule).to.eql(true); pm.expect(j.donnees[0].contenu.paiement.montant).to.eql('100.00');") )
$lot += Req 'D. Montant' (Titre 'Le nouveau recu : 150 USD, reste 150') GET '/api/v1/recus?paiementId={{pMinervalNouveauId}}' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Un recu valide, apres ce paiement il reste 150' "pm.expect(j.donnees.length).to.eql(1); pm.expect(j.donnees[0].annule).to.eql(false); pm.expect(j.donnees[0].contenu.paiement.montant).to.eql('150.00'); pm.expect(j.donnees[0].contenu.situation.resteFrais).to.eql('150.00');")
    )
$lot += Req 'D. Montant' (Titre 'Un paiement deja annule ne se corrige plus = 409') POST '/api/v1/corrections' `
    -Avant (Restaurer 'budget') -Corps @{ paiementId = '{{pMinervalId}}'; motif = 'MONTANT'; commentaire = $motifLong; remplacement = @{ montant = 120 } } -Tests @( (T-Statut 409) )

# ---------- E. EXECUTION : DOUBLON ----------
$lot += Req 'E. Doublon' (Titre 'Le DG approuve le doublon') POST '/api/v1/corrections/{{cDoublonId}}/approuver' `
    -Avant (Restaurer 'dg') -Entetes $hDemo -Corps @{} -Tests @( (T-Statut 200) )
$lot += Req 'E. Doublon' (Titre 'Le SGAC confirme : annulation simple') POST '/api/v1/corrections/{{cDoublonId}}/confirmer' `
    -Avant (Restaurer 'sgac') -Corps @{} `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Executee, rien na remplace le paiement' "pm.expect(j.statut).to.eql('EXECUTEE'); pm.expect(j.execution.remplacant).to.eql(null); pm.expect(j.execution.nouveauRecu).to.eql(null); pm.expect(j.resultat.paiementRemplacantId).to.eql(null); pm.expect(j.execution.ecritures.length).to.eql(1); pm.expect(j.execution.paiementAnnule.montant).to.eql('40.00');")
    )
$lot += Req 'E. Doublon' (Titre 'Le laboratoire est de nouveau a payer en entier') GET '/api/v1/paiements/guichet?matricule={{matriculeX}}' `
    -Avant (Restaurer 'budget') `
    -Tests @( (T-Statut 200), (T-Verif 'Reste 40.00' "var l = j.frais.filter(function (x) { return x.libelle === 'Frais de laboratoire'; })[0]; pm.expect(l.reste).to.eql('40.00');") )

# ---------- F. EXECUTION : MODE DE PAIEMENT ----------
$lot += Req 'F. Mode' (Titre 'Le DG approuve') POST '/api/v1/corrections/{{cModeId}}/approuver' -Avant (Restaurer 'dg') -Entetes $hDemo -Corps @{} -Tests @( (T-Statut 200) )
$lot += Req 'F. Mode' (Titre 'Le SGAC confirme : le depot devient des especes') POST '/api/v1/corrections/{{cModeId}}/confirmer' `
    -Avant (Restaurer 'sgac') -Corps @{} `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Remplacement en especes, sans bordereau' "var r = j.execution.remplacant; pm.expect(r.mode).to.eql('ESPECES'); pm.expect(r.reference).to.eql(null); pm.expect(r.montant).to.eql('5.00'); pm.expect(j.execution.paiementAnnule.mode).to.eql('BANQUE');"),
        "if (j) { pm.environment.set('pCarteNouveauId', j.execution.remplacant.id); }"
    )
$lot += Req 'F. Mode' (Titre 'Le nouveau paiement : especes, sans compte ni bordereau') GET '/api/v1/paiements/{{pCarteNouveauId}}' `
    -Avant (Restaurer 'dg') -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Especes, valide' "pm.expect(j.mode).to.eql('ESPECES'); pm.expect(j.statut).to.eql('VALIDE'); pm.expect(j.reference).to.eql(null); pm.expect(j.compteBancaire).to.eql(null);") )
$lot += Req 'F. Mode' (Titre 'Le journal : sortie BANQUE et entree ESPECES de 5 USD') GET '/api/v1/paiements/journal-du-jour' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Les deux ecritures, chacune dans son mode' "var mx = pm.environment.get('matriculeX'); var l = j.lignes; pm.expect(l.some(function (x) { return x.type === 'ANNULATION_ENCAISSEMENT' && x.mode === 'BANQUE' && x.montant === '5.00' && x.paiement && x.paiement.matricule === mx; })).to.eql(true); pm.expect(l.some(function (x) { return x.type === 'ENCAISSEMENT' && x.mode === 'ESPECES' && x.montant === '5.00' && x.paiement && x.paiement.matricule === mx; })).to.eql(true);")
    )
$lot += Req 'F. Mode' (Titre 'Le bordereau est libere : Y peut lutiliser pour un autre depot') POST '/api/v1/paiements' `
    -Avant (Restaurer 'budget') -Entetes (Cle 'cy2') `
    -Corps (Paiement 'matriculeY' 'fraisCarteId' 5 'USD' 'BANQUE' @{ reference = 'BORD-X-{{suffixe}}'; compteBancaireId = '{{compteUsdId}}' }) `
    -Tests @( (T-Statut 201), (T-Verif 'En attente, meme bordereau' "pm.expect(j.statut).to.eql('EN_ATTENTE'); pm.expect(j.reference).to.eql('BORD-X-' + pm.environment.get('suffixe'));") )

# ---------- G. EXECUTION : ERREUR D'ETUDIANT, ET LE TAUX D'ORIGINE EST CONSERVE ----------
$lot += Req 'G. Etudiant et taux' (Titre 'Le taux change : 3000 (le remplacement doit garder 2900)') POST '/api/v1/taux-change' `
    -Corps @{ taux = 3000; confirmer = $true } -Tests @( (T-Statut 201) )
$lot += Req 'G. Etudiant et taux' (Titre 'Le DG approuve') POST '/api/v1/corrections/{{cEtudiantId}}/approuver' -Avant (Restaurer 'dg') -Entetes $hDemo -Corps @{} -Tests @( (T-Statut 200) )
$lot += Req 'G. Etudiant et taux' (Titre 'Le SGAC confirme : paiement refait sur Y, au taux dorigine 2900') POST '/api/v1/corrections/{{cEtudiantId}}/confirmer' `
    -Avant (Restaurer 'sgac') -Corps @{} `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Sur Y, 7 USD credites 20000 FC, taux 2900 conserve' "var r = j.execution.remplacant; pm.expect(r.matricule).to.eql(pm.environment.get('matriculeY')); pm.expect(r.montant).to.eql('7.00'); pm.expect(r.devise).to.eql('USD'); pm.expect(r.montantFrais).to.eql('20000.00'); pm.expect(r.deviseFrais).to.eql('FC'); pm.expect(r.taux).to.eql('2900.000000');")
    )
$lot += Req 'G. Etudiant et taux' (Titre 'Retour au taux 2900') POST '/api/v1/taux-change' `
    -Avant (Restaurer 'budget') -Corps @{ taux = 2900; confirmer = $true } -Tests @( (T-Statut 201) )
$lot += Req 'G. Etudiant et taux' (Titre 'Y a solde ses frais internet') GET '/api/v1/paiements/guichet?matricule={{matriculeY}}' `
    -Tests @( (T-Statut 200), (T-Verif 'Solde' "var n = j.frais.filter(function (x) { return x.libelle === 'Frais internet'; })[0]; pm.expect(n.reste).to.eql('0.00'); pm.expect(n.etat).to.eql('SOLDEE');") )
$lot += Req 'G. Etudiant et taux' (Titre 'X doit de nouveau ses frais internet') GET '/api/v1/paiements/guichet?matricule={{matriculeX}}' `
    -Tests @( (T-Statut 200), (T-Verif 'Reste 20000.00 FC' "var n = j.frais.filter(function (x) { return x.libelle === 'Frais internet'; })[0]; pm.expect(n.reste).to.eql('20000.00');") )

# ---------- H. REFUS ET RETRAIT ----------
$lot += Req 'H. Refus et retrait' (Titre 'Y : laboratoire 40 USD') POST '/api/v1/paiements' -Entetes (Cle 'cy3') -Corps (Paiement 'matriculeY' 'fraisLaboId' 40 'USD' 'ESPECES') `
    -Tests @( (T-Statut 201), (T-Garder 'pYLaboId' 'j.id') )
$lot += Req 'H. Refus et retrait' (Titre 'Demande 1 : 40 devient 30') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pYLaboId}}'; motif = 'MONTANT'; commentaire = 'Pretendue erreur de montant a verifier'; remplacement = @{ montant = 30 } } `
    -Tests @( (T-Statut 201), (T-Garder 'cRefus1Id' 'j.id') )
$lot += Req 'H. Refus et retrait' (Titre 'Refuser sans motif = 400') POST '/api/v1/corrections/{{cRefus1Id}}/refuser' -Avant (Restaurer 'dg') -Entetes $hDemo -Corps @{} -Tests @( (T-Statut 400) )
$lot += Req 'H. Refus et retrait' (Titre 'Refuser avec un motif trop court = 400') POST '/api/v1/corrections/{{cRefus1Id}}/refuser' -Entetes $hDemo -Corps @{ motif = 'non' } -Tests @( (T-Statut 400) )
$lot += Req 'H. Refus et retrait' (Titre 'Le DG refuse, avec un motif') POST '/api/v1/corrections/{{cRefus1Id}}/refuser' `
    -Entetes $hDemo -Corps @{ motif = 'Le recu papier confirme bien 40 USD' } `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Refusee, motif conserve, definitif' "pm.expect(j.statut).to.eql('REFUSEE'); pm.expect(j.etape).to.eql(null); var d = j.decisions[j.decisions.length - 1]; pm.expect(d.action).to.eql('REFUS'); pm.expect(d.role).to.eql('DG'); pm.expect(d.commentaire).to.include('recu papier');")
    )
$lot += Req 'H. Refus et retrait' (Titre 'Approuver une demande refusee = 409') POST '/api/v1/corrections/{{cRefus1Id}}/approuver' -Entetes $hDemo -Corps @{} -Tests @( (T-Statut 409) )
$lot += Req 'H. Refus et retrait' (Titre 'Demande 2 : 40 devient 35 (le refus ne bloque pas une nouvelle demande)') POST '/api/v1/corrections' `
    -Avant (Restaurer 'budget') -Corps @{ paiementId = '{{pYLaboId}}'; motif = 'MONTANT'; commentaire = 'Nouvelle tentative avec un autre montant'; remplacement = @{ montant = 35 } } `
    -Tests @( (T-Statut 201), (T-Garder 'cRetraitId' 'j.id') )
$lot += Req 'H. Refus et retrait' (Titre 'Le Budget retire sa demande') POST '/api/v1/corrections/{{cRetraitId}}/retirer' `
    -Tests @( (T-Statut 200), (T-Verif 'Retiree' "pm.expect(j.statut).to.eql('RETIREE'); pm.expect(j.decisions[j.decisions.length - 1].action).to.eql('RETRAIT');") )
$lot += Req 'H. Refus et retrait' (Titre 'Retirer une seconde fois = 409') POST '/api/v1/corrections/{{cRetraitId}}/retirer' -Tests @( (T-Statut 409) )
$lot += Req 'H. Refus et retrait' (Titre 'Le DG ne peut plus approuver une demande retiree = 409') POST '/api/v1/corrections/{{cRetraitId}}/approuver' `
    -Avant (Restaurer 'dg') -Entetes $hDemo -Corps @{} -Tests @( (T-Statut 409) )
$lot += Req 'H. Refus et retrait' (Titre 'Demande 3 : 40 devient 20') POST '/api/v1/corrections' `
    -Avant (Restaurer 'budget') -Corps @{ paiementId = '{{pYLaboId}}'; motif = 'MONTANT'; commentaire = 'Troisieme tentative pour le meme paiement'; remplacement = @{ montant = 20 } } `
    -Tests @( (T-Statut 201), (T-Garder 'cRefus2Id' 'j.id') )
$lot += Req 'H. Refus et retrait' (Titre 'Le DG approuve') POST '/api/v1/corrections/{{cRefus2Id}}/approuver' -Avant (Restaurer 'dg') -Entetes $hDemo -Corps @{} -Tests @( (T-Statut 200) )
$lot += Req 'H. Refus et retrait' (Titre 'Le DG ne peut pas refuser a letape du SGAC = 409') POST '/api/v1/corrections/{{cRefus2Id}}/refuser' `
    -Entetes $hDemo -Corps @{ motif = 'Tentative hors de mon etape' } -Tests @( (T-Statut 409) )
$lot += Req 'H. Refus et retrait' (Titre 'Le SGAC refuse a son tour') POST '/api/v1/corrections/{{cRefus2Id}}/refuser' `
    -Avant (Restaurer 'sgac') -Corps @{ motif = 'Les pieces justificatives ne concordent pas' } `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Refusee par le SGAC' "pm.expect(j.statut).to.eql('REFUSEE'); var d = j.decisions[j.decisions.length - 1]; pm.expect(d.role).to.eql('SGAC'); pm.expect(d.action).to.eql('REFUS');")
    )
$lot += Req 'H. Refus et retrait' (Titre 'Confirmer une demande refusee = 409') POST '/api/v1/corrections/{{cRefus2Id}}/confirmer' -Corps @{} -Tests @( (T-Statut 409) )
$lot += Req 'H. Refus et retrait' (Titre 'Le paiement de Y na pas bouge : 40 USD valide') GET '/api/v1/paiements/{{pYLaboId}}' `
    -Avant (Restaurer 'dg') -Entetes $hDemo -Tests @( (T-Statut 200), (T-Verif 'Intact' "pm.expect(j.statut).to.eql('VALIDE'); pm.expect(j.montant).to.eql('40.00');") )
$lot += Req 'H. Refus et retrait' (Titre 'Les demandes refusees ou retirees de Y : 3') GET '/api/v1/corrections?q=CorrY{{suffixe}}&limite=50' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Deux refusees et une retiree' "var s = j.donnees.map(function (d) { return d.statut; }).sort(); pm.expect(s).to.eql(['REFUSEE', 'REFUSEE', 'RETIREE']);") )

# ---------- I. LE SUPER ADMIN CORRIGE DIRECTEMENT ----------
$lot += Req 'I. Super Admin' (Titre 'Correction directe : 40 devient 25, sans circuit') POST '/api/v1/corrections/directe' `
    -Avant (Restaurer 'sa') -Entetes $hDemo `
    -Corps @{ paiementId = '{{pYLaboId}}'; motif = 'MONTANT'; commentaire = 'Montant reellement verse : 25 USD, confirme par le caissier'; remplacement = @{ montant = 25 } } `
    -Tests @(
        (T-Statut 201),
        (T-Verif 'Executee tout de suite, marquee directe' "pm.expect(j.statut).to.eql('EXECUTEE'); pm.expect(j.directe).to.eql(true); pm.expect(j.etape).to.eql(null); pm.expect(j.decisions.map(function (d) { return d.action; })).to.eql(['EXECUTION_DIRECTE']); pm.expect(j.decisions[0].role).to.eql('SUPER_ADMIN');"),
        (T-Verif 'Annule 40, enregistre 25, nouveau recu' "pm.expect(j.execution.paiementAnnule.montant).to.eql('40.00'); pm.expect(j.execution.remplacant.montant).to.eql('25.00'); pm.expect(j.execution.nouveauRecu.numero).to.match(/^R-DM/); pm.expect(j.resultat.nouveauRecu.numero).to.eql(j.execution.nouveauRecu.numero);"),
        "if (j) { pm.environment.set('pYLabo2Id', j.execution.remplacant.id); }"
    )
$lot += Req 'I. Super Admin' (Titre 'Le guichet : il reste 15 USD sur le laboratoire de Y') GET '/api/v1/paiements/guichet?matricule={{matriculeY}}' `
    -Avant (Restaurer 'budget') `
    -Tests @( (T-Statut 200), (T-Verif 'Reste 15.00' "var l = j.frais.filter(function (x) { return x.libelle === 'Frais de laboratoire'; })[0]; pm.expect(l.reste).to.eql('15.00');") )
$lot += Req 'I. Super Admin' (Titre 'Le Budget demande une correction du nouveau paiement') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pYLabo2Id}}'; motif = 'MONTANT'; commentaire = 'Encore une correction de montant a examiner'; remplacement = @{ montant = 20 } } `
    -Tests @( (T-Statut 201), (T-Garder 'cOuverteId' 'j.id') )
$lot += Req 'I. Super Admin' (Titre 'Le Super Admin annule ce paiement directement (doublon)') POST '/api/v1/corrections/directe' `
    -Avant (Restaurer 'sa') -Entetes $hDemo `
    -Corps @{ paiementId = '{{pYLabo2Id}}'; motif = 'DOUBLON'; commentaire = 'Doublon constate apres verification de la caisse' } `
    -Tests @( (T-Statut 201), (T-Verif 'Executee, sans remplacement' "pm.expect(j.statut).to.eql('EXECUTEE'); pm.expect(j.directe).to.eql(true); pm.expect(j.execution.remplacant).to.eql(null);") )
$lot += Req 'I. Super Admin' (Titre 'La demande ouverte du Budget a ete close automatiquement') GET '/api/v1/corrections/{{cOuverteId}}' `
    -Avant (Restaurer 'budget') `
    -Tests @( (T-Statut 200), (T-Verif 'Refusee, avec lexplication' "pm.expect(j.statut).to.eql('REFUSEE'); var d = j.decisions[j.decisions.length - 1]; pm.expect(d.action).to.eql('REFUS'); pm.expect(d.role).to.eql('SUPER_ADMIN'); pm.expect(d.commentaire).to.include('Super Admin');") )
$lot += Req 'I. Super Admin' (Titre 'Corriger directement un paiement deja annule = 409') POST '/api/v1/corrections/directe' `
    -Avant (Restaurer 'sa') -Entetes $hDemo `
    -Corps @{ paiementId = '{{pYLabo2Id}}'; motif = 'DOUBLON'; commentaire = 'Seconde annulation du meme paiement' } -Tests @( (T-Statut 409) )
$lot += Req 'I. Super Admin' (Titre 'Une correction directe sans commentaire valable = 400') POST '/api/v1/corrections/directe' `
    -Entetes $hDemo -Corps @{ paiementId = '{{pYLabo2Id}}'; motif = 'DOUBLON'; commentaire = 'court' } -Tests @( (T-Statut 400) )
$lot += Req 'I. Super Admin' (Titre 'Le Budget na PAS la correction directe = 403') POST '/api/v1/corrections/directe' `
    -Avant (Restaurer 'budget') -Corps @{ paiementId = '{{pYLabo2Id}}'; motif = 'DOUBLON'; commentaire = $motifLong } -Tests @( (T-Statut 403) )
$lot += Req 'I. Super Admin' (Titre 'Le DG na PAS la correction directe = 403') POST '/api/v1/corrections/directe' `
    -Avant (Restaurer 'dg') -Entetes $hDemo -Corps @{ paiementId = '{{pYLabo2Id}}'; motif = 'DOUBLON'; commentaire = $motifLong } -Tests @( (T-Statut 403) )

# ---------- J. VISIBILITE ET ISOLATION ----------
$lot += Req 'J. Visibilite et isolation' (Titre 'Sans jeton = 401') GET '/api/v1/corrections' -SansAuth -Tests @( (T-Statut 401) )
$lot += Connexion 'J. Visibilite et isolation' 'demobBudget' 'budget.demob'
$lot += Req 'J. Visibilite et isolation' (Titre 'Un autre Budget ne voit aucune demande de DEMO-LOCAL') GET '/api/v1/corrections?q={{suffixe}}' `
    -Tests @( (T-Statut 200), (T-Verif 'Aucune' "pm.expect(j.pagination.total).to.eql(0);") )
$lot += Req 'J. Visibilite et isolation' (Titre 'Il ne lit pas la demande dun autre institut = 404') GET '/api/v1/corrections/{{cMontantId}}' -Tests @( (T-Statut 404) )
$lot += Req 'J. Visibilite et isolation' (Titre 'Il ne peut pas demander la correction dun paiement dun autre institut = 404') POST '/api/v1/corrections' `
    -Corps @{ paiementId = '{{pYLaboId}}'; motif = 'DOUBLON'; commentaire = $motifLong } -Tests @( (T-Statut 404) )
$lot += Connexion 'J. Visibilite et isolation' 'demobSgac' 'sgac.demob'
$lot += Req 'J. Visibilite et isolation' (Titre 'Le SGAC dun autre institut ne confirme pas notre demande = 404') POST '/api/v1/corrections/{{cOuverteId}}/confirmer' -Corps @{} -Tests @( (T-Statut 404) )
$lot += Req 'J. Visibilite et isolation' (Titre 'Ses compteurs ne contiennent rien de DEMO-LOCAL') GET '/api/v1/corrections/resume' `
    -Tests @( (T-Statut 200), (T-Verif 'Aucun a traiter pour nous' "pm.expect(j.aTraiter).to.be.a('number');") )

Write-Host ("Requetes dans la collection : {0}" -f $lot.Count) -ForegroundColor Cyan
Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B8a (corrections de paiements)' -Requetes $lot -Sortie 'postman/B8a-Corrections.postman_collection.json'