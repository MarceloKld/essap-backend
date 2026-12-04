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
function Corps($fraisVar, $montant, $devise, $mode, $extra) {
    $c = @{ matricule = '{{matricule}}'; fraisId = "{{$fraisVar}}"; montant = $montant; devise = $devise; mode = $mode }
    if ($extra) { foreach ($k in $extra.Keys) { $c[$k] = $extra[$k] } }
    return $c
}
$parPaiement = '/api/v1/recus/mes-recus-du-jour?paiementId='

# ---------- A. PREPARATION : un nouvel etudiant inscrit en L1 ----------
$lot += Req 'A. Preparation' '01 - Connexion sgac.demo' POST '/api/v1/auth/connexion' -SansAuth `
    -Avant @(
        "var s = String(Date.now()).slice(-8);",
        "pm.environment.set('suffixe', s);",
        "pm.environment.set('telCand', '+2439' + s);"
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
        nom = 'Payeur{{suffixe}}'; postnom = 'Postman'; prenom = 'B6d'; sexe = 'F'; dateNaissance = '2005-04-20'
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
    -Tests @(
        (T-Statut 200),
        "if (j) { pm.environment.set('matricule', j.etudiant.matricule); pm.environment.set('etuId', j.etudiant.id); }"
    )

$lot += Connexion 'A. Preparation' 'budget' 'budget.demo' '06'

$lot += Req 'A. Preparation' '07 - Fixer le taux a 2900 (calculs previsibles)' POST '/api/v1/taux-change' `
    -Corps @{ taux = 2900; confirmer = $true } `
    -Tests @( (T-Statut 201) )

$lot += Req 'A. Preparation' '08 - Guichet : identifiants des frais' GET '/api/v1/paiements/guichet?matricule={{matricule}}' `
    -Tests @(
        (T-Statut 200),
        "if (j) { var f = j.frais; pm.environment.set('fraisInscId', f.filter(function (x) { return x.categorie === 'INSCRIPTION'; })[0].fraisId); pm.environment.set('fraisMinervalId', f.filter(function (x) { return x.categorie === 'MINERVAL'; })[0].fraisId); pm.environment.set('fraisLaboId', f.filter(function (x) { return x.libelle === 'Frais de laboratoire'; })[0].fraisId); pm.environment.set('fraisInternetId', f.filter(function (x) { return x.libelle === 'Frais internet'; })[0].fraisId); }"
    )

$lot += Req 'A. Preparation' '09 - Un compte bancaire en USD' GET '/api/v1/comptes-bancaires?devise=USD&actif=true' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('compteUsdId', j.donnees[0].id); }" )

# ---------- B. EMISSION ET NUMEROTATION ----------
$lot += Req 'B. Emission des recus' '10 - Inscription : 50 USD en especes (validee tout de suite)' POST '/api/v1/paiements' `
    -Entetes (Cle 'r1') -Corps (Corps 'fraisInscId' 50 'USD' 'ESPECES') `
    -Tests @( (T-Statut 201), (T-Garder 'paiementInscId' 'j.id') )

$lot += Req 'B. Emission des recus' '11 - Un recu a ete emis automatiquement' GET ($parPaiement + '{{paiementInscId}}') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Un seul recu pour ce paiement' "pm.expect(j.recus.length).to.eql(1);"),
        (T-Verif 'Numero R-PREFIXE+AA-NNNNNN' "var n = j.recus[0].numero; pm.expect(n).to.match(/^R-DM[0-9]{2}-[0-9]{6}/); pm.expect(n.length).to.eql(13);"),
        (T-Verif 'Etudiant, classe, annee, frais' "var c = j.recus[0].contenu; pm.expect(c.etudiant.matricule).to.eql(pm.environment.get('matricule')); pm.expect(c.etudiant.nom).to.include('Payeur'); pm.expect(c.classe.code).to.eql('L1'); pm.expect(c.annee).to.eql('2026-2027'); pm.expect(c.frais.categorie).to.eql('INSCRIPTION');"),
        (T-Verif 'Paiement : 50.00 USD en especes, sans conversion' "var c = j.recus[0].contenu; pm.expect(c.paiement.montant).to.eql('50.00'); pm.expect(c.paiement.devise).to.eql('USD'); pm.expect(c.paiement.mode).to.eql('ESPECES'); pm.expect(c.conversion).to.eql(null);"),
        (T-Verif 'Reste sur ce frais : 0 ; dette academique au moins 300 USD' "var s = j.recus[0].contenu.situation; pm.expect(s.resteFrais).to.eql('0.00'); var d = s.detteAcademique.filter(function (x) { return x.devise === 'USD'; })[0]; pm.expect(Number(d.montant)).to.be.at.least(300);"),
        (T-Verif 'Retard : la premiere tranche du minerval est echue' "var r = j.recus[0].contenu.situation.retardAcademique.filter(function (x) { return x.devise === 'USD'; })[0]; pm.expect(Number(r.montant)).to.be.at.least(100);"),
        (T-Verif 'Entete de linstitut renseigne' "pm.expect(j.recus[0].contenu.institut.nom).to.be.a('string').and.not.empty;"),
        (T-Verif 'Pas encore imprime' "var i = j.recus[0].impressions; pm.expect(i.originalImprime).to.eql(false); pm.expect(i.duplicatas).to.eql(0); pm.expect(j.recus[0].annule).to.eql(false);"),
        "if (j) { var r = j.recus[0]; pm.environment.set('recuId', r.id); pm.environment.set('n1', String(parseInt(r.numero.slice(-6), 10))); }"
    )

$lot += Req 'B. Emission des recus' '12 - Minerval : 100000 FC (converti au taux du jour)' POST '/api/v1/paiements' `
    -Entetes (Cle 'r2') -Corps (Corps 'fraisMinervalId' 100000 'FC' 'ESPECES') `
    -Tests @( (T-Statut 201), (T-Garder 'paiementMinervalId' 'j.id') )

$lot += Req 'B. Emission des recus' '13 - Son recu garde la conversion et le numero suivant' GET ($parPaiement + '{{paiementMinervalId}}') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Recu en FC, credite 34.48 USD au taux 2900' "var c = j.recus[0].contenu; pm.expect(c.paiement.devise).to.eql('FC'); pm.expect(c.paiement.montant).to.eql('100000.00'); pm.expect(c.conversion.taux).to.eql('2900.000000'); pm.expect(c.conversion.montantCredite).to.eql('34.48'); pm.expect(c.conversion.deviseFrais).to.eql('USD');"),
        (T-Verif 'Reste sur le minerval : 265.52 USD' "pm.expect(j.recus[0].contenu.situation.resteFrais).to.eql('265.52'); pm.expect(j.recus[0].contenu.situation.deviseFrais).to.eql('USD');"),
        (T-Verif 'Numero = precedent + 1 (aucun trou)' "var n = parseInt(j.recus[0].numero.slice(-6), 10); pm.expect(n).to.eql(Number(pm.environment.get('n1')) + 1);"),
        "if (j) { pm.environment.set('n2', String(parseInt(j.recus[0].numero.slice(-6), 10))); }"
    )

$lot += Req 'B. Emission des recus' '14 - Depot bancaire de 40 USD (labo) : en attente' POST '/api/v1/paiements' `
    -Entetes (Cle 'r3') -Corps (Corps 'fraisLaboId' 40 'USD' 'BANQUE' @{ reference = 'BORD-{{suffixe}}'; compteBancaireId = '{{compteUsdId}}' }) `
    -Tests @( (T-Statut 201), (T-Verif 'En attente' "pm.expect(j.statut).to.eql('EN_ATTENTE');"), (T-Garder 'paiementBanqueId' 'j.id') )

$lot += Req 'B. Emission des recus' '15 - Pas de recu tant que le paiement nest pas valide' GET ($parPaiement + '{{paiementBanqueId}}') `
    -Tests @( (T-Statut 200), (T-Verif 'Aucun recu' "pm.expect(j.recus.length).to.eql(0);") )

$lot += Req 'B. Emission des recus' '16 - Valider le depot' POST '/api/v1/paiements/{{paiementBanqueId}}/valider' `
    -Tests @( (T-Statut 200), (T-Verif 'Valide' "pm.expect(j.statut).to.eql('VALIDE');") )

$lot += Req 'B. Emission des recus' '17 - Le recu apparait a la validation, avec le compte masque' GET ($parPaiement + '{{paiementBanqueId}}') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Un recu, mode BANQUE, bordereau, compte masque' "pm.expect(j.recus.length).to.eql(1); var p = j.recus[0].contenu.paiement; pm.expect(p.mode).to.eql('BANQUE'); pm.expect(p.reference).to.eql('BORD-' + pm.environment.get('suffixe')); pm.expect(p.compte.numero).to.match(/^[*]{4}/);"),
        (T-Verif 'Numero = precedent + 1' "var n = parseInt(j.recus[0].numero.slice(-6), 10); pm.expect(n).to.eql(Number(pm.environment.get('n2')) + 1);"),
        "if (j) { pm.environment.set('n3', String(parseInt(j.recus[0].numero.slice(-6), 10))); }"
    )

$lot += Req 'B. Emission des recus' '18 - Un paiement REFUSE (trop eleve) ne consomme aucun numero' POST '/api/v1/paiements' `
    -Entetes (Cle 'r4') -Corps (Corps 'fraisMinervalId' 500 'USD' 'ESPECES') -Tests @( (T-Statut 409) )

$lot += Req 'B. Emission des recus' '19 - Frais internet (en FC) paye 7 USD' POST '/api/v1/paiements' `
    -Entetes (Cle 'r5') -Corps (Corps 'fraisInternetId' 7 'USD' 'ESPECES') `
    -Tests @( (T-Statut 201), (T-Garder 'paiementInternetId' 'j.id') )

$lot += Req 'B. Emission des recus' '20 - Son recu : numero suivant, frais en FC credite en entier' GET ($parPaiement + '{{paiementInternetId}}') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Numero = precedent + 1 (le refus na rien consomme)' "var n = parseInt(j.recus[0].numero.slice(-6), 10); pm.expect(n).to.eql(Number(pm.environment.get('n3')) + 1);"),
        (T-Verif 'Recu 7 USD, credite 20000.00 FC' "var c = j.recus[0].contenu; pm.expect(c.paiement.devise).to.eql('USD'); pm.expect(c.conversion.deviseFrais).to.eql('FC'); pm.expect(c.conversion.montantCredite).to.eql('20000.00'); pm.expect(c.situation.resteFrais).to.eql('0.00');")
    )

$lot += Req 'B. Emission des recus' '21 - Double-clic sur ce paiement : 200, meme paiement' POST '/api/v1/paiements' `
    -Entetes (Cle 'r5') -Corps (Corps 'fraisInternetId' 7 'USD' 'ESPECES') `
    -Tests @( (T-Statut 200), (T-Verif 'Meme paiement' "pm.expect(j.id).to.eql(pm.environment.get('paiementInternetId'));") )

$lot += Req 'B. Emission des recus' '22 - Toujours UN SEUL recu pour ce paiement' GET ($parPaiement + '{{paiementInternetId}}') `
    -Tests @( (T-Statut 200), (T-Verif 'Un seul recu' "pm.expect(j.recus.length).to.eql(1);") )

# ---------- C. ORIGINAL ET DUPLICATA ----------
$lot += Req 'C. Original et duplicata' '23 - Premiere impression : ORIGINAL' POST '/api/v1/recus/mes-recus-du-jour/{{recuId}}/imprimer' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'ORIGINAL, pas de numero de duplicata' "pm.expect(j.mention).to.eql('ORIGINAL'); pm.expect(j.numeroDuplicata).to.eql(null); pm.expect(j.recu.impressions.originalImprime).to.eql(true); pm.expect(j.recu.impressions.duplicatas).to.eql(0);")
    )

$lot += Req 'C. Original et duplicata' '24 - Deuxieme impression : DUPLICATA 1' POST '/api/v1/recus/mes-recus-du-jour/{{recuId}}/imprimer' `
    -Tests @( (T-Statut 200), (T-Verif 'DUPLICATA 1' "pm.expect(j.mention).to.match(/^DUPLICATA/); pm.expect(j.numeroDuplicata).to.eql(1);") )

$lot += Req 'C. Original et duplicata' '25 - Troisieme impression : DUPLICATA 2' POST '/api/v1/recus/mes-recus-du-jour/{{recuId}}/imprimer' `
    -Tests @( (T-Statut 200), (T-Verif 'DUPLICATA 2' "pm.expect(j.numeroDuplicata).to.eql(2);") )

$lot += Req 'C. Original et duplicata' '26 - Le compteur est conserve' GET '/api/v1/recus/mes-recus-du-jour/{{recuId}}' `
    -Tests @(
        (T-Statut 200),
        (T-Verif '2 duplicatas, original imprime' "pm.expect(j.impressions.duplicatas).to.eql(2); pm.expect(j.impressions.originalImprime).to.eql(true);"),
        (T-Verif 'Le contenu na pas change' "pm.expect(j.contenu.paiement.montant).to.eql('50.00'); pm.expect(j.numero).to.eql(j.contenu.numero);")
    )

# ---------- D. PAIEMENT ANNULE : LE RECU RESTE, MARQUE ANNULE ----------
$lot += Connexion 'D. Paiement annule' 'sa' 'superadmin' '27'

$lot += Req 'D. Paiement annule' '28 - Identifiant de lInstitut DEMO-LOCAL' GET '/api/v1/instituts?q=DEMO-LOCAL' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('institutDemoId', String(j.donnees[0].id)); }" )

$lot += Req 'D. Paiement annule' '29 - Le Super Admin annule le depot VALIDE' POST '/api/v1/paiements/{{paiementBanqueId}}/annulation-validee' `
    -Entetes $hDemo -Corps @{ motif = 'Bordereau finalement rejete par la banque' } `
    -Tests @( (T-Statut 200), (T-Verif 'Annule' "pm.expect(j.statut).to.eql('ANNULE');") )

$lot += Connexion 'D. Paiement annule' 'dg' 'dg.demo' '30'

$lot += Req 'D. Paiement annule' '31 - Le DG retrouve le recu : toujours la, marque annule' GET '/api/v1/recus?paiementId={{paiementBanqueId}}' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Recu conserve, annule, motif visible' "pm.expect(j.donnees.length).to.eql(1); var r = j.donnees[0]; pm.expect(r.annule).to.eql(true); pm.expect(r.motifAnnulation).to.include('rejete');"),
        (T-Verif 'Linstantane est intact' "pm.expect(j.donnees[0].contenu.paiement.montant).to.eql('40.00');"),
        "if (j) { pm.environment.set('recuBanqueId', j.donnees[0].id); }"
    )

$lot += Req 'D. Paiement annule' '32 - Imprimer ce recu : ANNULE, sans duplicata' POST '/api/v1/recus/{{recuBanqueId}}/imprimer' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'ANNULE, aucun numero de duplicata' "pm.expect(j.mention).to.include('ANNUL'); pm.expect(j.numeroDuplicata).to.eql(null);") )

$lot += Req 'D. Paiement annule' '33 - Cette impression na rien compte' GET '/api/v1/recus/{{recuBanqueId}}' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Aucun compteur' "pm.expect(j.impressions.duplicatas).to.eql(0); pm.expect(j.impressions.originalImprime).to.eql(false);") )

# ---------- E. QUI VOIT QUOI ----------
$lot += Req 'E. Roles' '34 - Le SGAC voit tous les recus de letudiant' GET '/api/v1/recus?q={{matricule}}&limite=50' `
    -Avant (Restaurer 'sgac') `
    -Tests @( (T-Statut 200), (T-Verif 'Exactement 4 recus (inscription, minerval, depot, internet)' "pm.expect(j.pagination.total).to.eql(4);") )

$lot += Req 'E. Roles' '35 - Le SGAC lit un recu avec son instantane' GET '/api/v1/recus/{{recuId}}' `
    -Tests @( (T-Statut 200), (T-Verif 'Contenu complet' "pm.expect(j.contenu.etudiant.matricule).to.eql(pm.environment.get('matricule')); pm.expect(j.contenu.situation).to.have.property('detteAcademique');") )

$lot += Req 'E. Roles' '36 - Le SGAC imprime : le duplicata suit (numero 3)' POST '/api/v1/recus/{{recuId}}/imprimer' `
    -Tests @( (T-Statut 200), (T-Verif 'DUPLICATA 3' "pm.expect(j.numeroDuplicata).to.eql(3);") )

$lot += Req 'E. Roles' '37 - Le SGAC na pas de reçus personnels = 403' GET '/api/v1/recus/mes-recus-du-jour' `
    -Tests @( (T-Statut 403) )

$lot += Req 'E. Roles' '38 - Le Budget voit SES recus du jour, dont le recu annule' GET '/api/v1/recus/mes-recus-du-jour' `
    -Avant (Restaurer 'budget') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Au moins ses 4 recus, dont un annule' "pm.expect(j.recus.length).to.be.at.least(4); pm.expect(j.recus.some(function (r) { return r.annule === true; })).to.eql(true);")
    )

$lot += Req 'E. Roles' '39 - Le Budget lit un de ses recus' GET '/api/v1/recus/mes-recus-du-jour/{{recuId}}' `
    -Tests @( (T-Statut 200) )

$lot += Req 'E. Roles' '40 - Le Budget ne voit PAS la liste generale = 403' GET '/api/v1/recus' -Tests @( (T-Statut 403) )
$lot += Req 'E. Roles' '41 - Le Budget ne lit PAS par la route generale = 403' GET '/api/v1/recus/{{recuId}}' -Tests @( (T-Statut 403) )
$lot += Req 'E. Roles' '42 - Le Budget nimprime PAS par la route generale = 403' POST '/api/v1/recus/{{recuId}}/imprimer' -Tests @( (T-Statut 403) )
$lot += Req 'E. Roles' '43 - SANS jeton = 401' GET '/api/v1/recus/mes-recus-du-jour' -SansAuth -Tests @( (T-Statut 401) )

# ---------- F. ISOLATION ENTRE INSTITUTS ----------
$lot += Connexion 'F. Isolation' 'demobBudget' 'budget.demob' '44'

$lot += Req 'F. Isolation' '45 - Un autre institut ne lit pas ce recu = 404' GET '/api/v1/recus/mes-recus-du-jour/{{recuId}}' -Tests @( (T-Statut 404) )

$lot += Req 'F. Isolation' '46 - Ses recus du jour ne contiennent rien de DEMO-LOCAL' GET '/api/v1/recus/mes-recus-du-jour' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Aucun recu de cet etudiant' "pm.expect(j.recus.filter(function (r) { return r.contenu.etudiant.matricule === pm.environment.get('matricule'); }).length).to.eql(0);")
    )

$lot += Req 'F. Isolation' '47 - Il ne peut pas imprimer ce recu = 404' POST '/api/v1/recus/mes-recus-du-jour/{{recuId}}/imprimer' -Tests @( (T-Statut 404) )

$lot += Connexion 'F. Isolation' 'demobSgac' 'sgac.demob' '48'

$lot += Req 'F. Isolation' '49 - Le SGAC dun autre institut ne lit pas ce recu = 404' GET '/api/v1/recus/{{recuId}}' -Tests @( (T-Statut 404) )

$lot += Req 'F. Isolation' '50 - Sa liste ne contient rien de cet etudiant' GET '/api/v1/recus?q={{matricule}}' `
    -Tests @( (T-Statut 200), (T-Verif 'Aucun resultat' "pm.expect(j.pagination.total).to.eql(0);") )

Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B6d (recus : numerotation, instantane, duplicata)' -Requetes $lot -Sortie 'postman/B6d-Recus.postman_collection.json'