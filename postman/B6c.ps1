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
# Chaque paiement porte une cle unique (anti double-clic) ; le suffixe change a chaque execution
function Cle($nom) { @{ 'Idempotency-Key' = "$nom-{{suffixe}}" } }
function Corps($fraisVar, $montant, $devise, $mode, $extra) {
    $c = @{ matricule = '{{matricule}}'; fraisId = "{{$fraisVar}}"; montant = $montant; devise = $devise; mode = $mode }
    if ($extra) { foreach ($k in $extra.Keys) { $c[$k] = $extra[$k] } }
    return $c
}
$trouve = "function (x) { return x.categorie === 'MINERVAL'; }"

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
        nom = 'Payeur{{suffixe}}'; postnom = 'Postman'; prenom = 'B6c'; sexe = 'F'; dateNaissance = '2005-04-20'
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
        (T-Verif 'Matricule attribue' "pm.expect(j.etudiant.matricule).to.match(/^DM26/);"),
        "if (j) { pm.environment.set('matricule', j.etudiant.matricule); pm.environment.set('etuId', j.etudiant.id); }"
    )

$lot += Connexion 'A. Preparation' 'budget' 'budget.demo' '06'

$lot += Req 'A. Preparation' '07 - Fixer le taux a 2900 (pour des calculs previsibles)' POST '/api/v1/taux-change' `
    -Corps @{ taux = 2900; confirmer = $true } `
    -Tests @( (T-Statut 201), (T-Verif 'Taux 2900' "pm.expect(j.taux).to.eql('2900.000000');") )

# ---------- B. LE GUICHET ----------
$lot += Req 'B. Guichet' '08 - Vue guichet : un nouvel etudiant doit encore regler son inscription' GET '/api/v1/paiements/guichet?matricule={{matricule}}' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Etudiant L1, inscription non validee' "pm.expect(j.etudiant.matricule).to.eql(pm.environment.get('matricule')); pm.expect(j.classe).to.eql('L1'); pm.expect(j.inscriptionValidee).to.eql(false);"),
        (T-Verif 'Inscription 50 USD, minerval 300 USD, internet 20000 FC' "var f = j.frais; var i = f.filter(function (x) { return x.categorie === 'INSCRIPTION'; })[0]; var m = f.filter(function (x) { return x.categorie === 'MINERVAL'; })[0]; var n = f.filter(function (x) { return x.libelle === 'Frais internet'; })[0]; pm.expect(i.reste).to.eql('50.00'); pm.expect(m.reste).to.eql('300.00'); pm.expect(n.devise).to.eql('FC'); pm.expect(n.reste).to.eql('20000.00');"),
        (T-Verif 'Pas de frais de reinscription pour une premiere inscription' "pm.expect(j.frais.filter(function (x) { return x.categorie === 'REINSCRIPTION'; }).length).to.eql(0);"),
        (T-Verif 'Minerval : premiere tranche en retard, fin le 30 novembre 2026' "var m = j.frais.filter(function (x) { return x.categorie === 'MINERVAL'; })[0]; pm.expect(m.etat).to.eql('EN_RETARD'); pm.expect(m.prochaineEcheance.echeanceLe).to.eql('2026-11-30');"),
        (T-Verif 'Equivalent dans lautre devise : 50 USD = 145000 FC' "var i = j.frais.filter(function (x) { return x.categorie === 'INSCRIPTION'; })[0]; pm.expect(i.resteAutreDevise.devise).to.eql('FC'); pm.expect(i.resteAutreDevise.montant).to.eql('145000.00');"),
        (T-Verif 'Le guichet nexpose aucun historique' "pm.expect(pm.response.text()).to.not.include('historique');"),
        "if (j) { var f = j.frais; pm.environment.set('fraisInscId', f.filter(function (x) { return x.categorie === 'INSCRIPTION'; })[0].fraisId); pm.environment.set('fraisMinervalId', f.filter(function (x) { return x.categorie === 'MINERVAL'; })[0].fraisId); pm.environment.set('fraisInternetId', f.filter(function (x) { return x.libelle === 'Frais internet'; })[0].fraisId); pm.environment.set('fraisLaboId', f.filter(function (x) { return x.libelle === 'Frais de laboratoire'; })[0].fraisId); pm.environment.set('fraisCarteId', f.filter(function (x) { return x.categorie === 'CARTE' && x.devise === 'USD' && x.libelle.indexOf('tudiant') >= 0; })[0].fraisId); }"
    )

$lot += Req 'B. Guichet' '09 - Matricule inconnu = 404' GET '/api/v1/paiements/guichet?matricule=ZZ999999' -Tests @( (T-Statut 404) )
$lot += Req 'B. Guichet' '10 - Sans matricule = 400' GET '/api/v1/paiements/guichet' -Tests @( (T-Statut 400) )

# ---------- C. LA REGLE DINSCRIPTION ET LANTI DOUBLE-CLIC ----------
$lot += Req 'C. Inscription et double-clic' '11 - Le minerval AVANT linscription = 409' POST '/api/v1/paiements' `
    -Entetes (Cle 'min0') -Corps (Corps 'fraisMinervalId' 100 'USD' 'ESPECES') `
    -Tests @( (T-Statut 409), (T-Verif 'Message : inscription' "pm.expect(j.message).to.include('inscription');") )

$lot += Req 'C. Inscription et double-clic' '12 - Sans Idempotency-Key = 400' POST '/api/v1/paiements' `
    -Corps (Corps 'fraisInscId' 50 'USD' 'ESPECES') `
    -Tests @( (T-Statut 400), (T-Verif 'Message : Idempotency-Key' "pm.expect(j.message).to.include('Idempotency-Key');") )

$lot += Req 'C. Inscription et double-clic' '13 - Inscription en acompte (20 USD) = 400' POST '/api/v1/paiements' `
    -Entetes (Cle 'acompte') -Corps (Corps 'fraisInscId' 20 'USD' 'ESPECES') `
    -Tests @( (T-Statut 400), (T-Verif 'Une seule fois' "pm.expect(j.message).to.include('une seule fois');") )

$lot += Req 'C. Inscription et double-clic' '14 - Inscription : 50 USD en especes, validee tout de suite' POST '/api/v1/paiements' `
    -Entetes (Cle 'insc') -Corps (Corps 'fraisInscId' 50 'USD' 'ESPECES') `
    -Tests @(
        (T-Statut 201),
        (T-Verif 'Valide, 50.00 USD, premier envoi' "pm.expect(j.statut).to.eql('VALIDE'); pm.expect(j.montantFrais).to.eql('50.00'); pm.expect(j.deviseFrais).to.eql('USD'); pm.expect(j.taux).to.eql(null); pm.expect(j.dejaEnregistre).to.eql(false);"),
        (T-Garder 'paiementInscId' 'j.id')
    )

$lot += Req 'C. Inscription et double-clic' '15 - Meme envoi repete (double-clic) : 200, MEME paiement' POST '/api/v1/paiements' `
    -Entetes (Cle 'insc') -Corps (Corps 'fraisInscId' 50 'USD' 'ESPECES') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Meme paiement, signale comme deja enregistre' "pm.expect(j.id).to.eql(pm.environment.get('paiementInscId')); pm.expect(j.dejaEnregistre).to.eql(true);")
    )

$lot += Req 'C. Inscription et double-clic' '16 - Meme cle pour une AUTRE demande = 409' POST '/api/v1/paiements' `
    -Entetes (Cle 'insc') -Corps (Corps 'fraisInscId' 49 'USD' 'ESPECES') -Tests @( (T-Statut 409) )

$lot += Req 'C. Inscription et double-clic' '17 - Payer une seconde fois linscription = 409 (deja soldee)' POST '/api/v1/paiements' `
    -Entetes (Cle 'insc2') -Corps (Corps 'fraisInscId' 50 'USD' 'ESPECES') `
    -Tests @( (T-Statut 409), (T-Verif 'Message : solde' "pm.expect(j.message).to.include('sold');") )

$lot += Req 'C. Inscription et double-clic' '18 - Guichet : inscription validee, les autres frais sont ouverts' GET '/api/v1/paiements/guichet?matricule={{matricule}}' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Inscription validee' "pm.expect(j.inscriptionValidee).to.eql(true);"),
        (T-Verif 'Frais dinscription : reste 0, soldee' "var i = j.frais.filter(function (x) { return x.categorie === 'INSCRIPTION'; })[0]; pm.expect(i.reste).to.eql('0.00'); pm.expect(i.etat).to.eql('SOLDEE');")
    )

# ---------- D. LE MINERVAL, EN DOLLARS ET EN FRANCS ----------
$lot += Req 'D. Minerval USD et FC' '19 - Minerval : 150 USD en especes' POST '/api/v1/paiements' `
    -Entetes (Cle 'min1') -Corps (Corps 'fraisMinervalId' 150 'USD' 'ESPECES') `
    -Tests @( (T-Statut 201), (T-Verif 'Valide, 150.00' "pm.expect(j.statut).to.eql('VALIDE'); pm.expect(j.montantFrais).to.eql('150.00');") )

$lot += Req 'D. Minerval USD et FC' '20 - Trop-percu : 200 USD pour un reste de 150 = 409' POST '/api/v1/paiements' `
    -Entetes (Cle 'min2') -Corps (Corps 'fraisMinervalId' 200 'USD' 'ESPECES') `
    -Tests @( (T-Statut 409), (T-Verif 'Message : reste, avec le montant exact' "pm.expect(j.message).to.include('reste'); pm.expect(j.message).to.include('150.00');") )

$lot += Req 'D. Minerval USD et FC' '21 - Guichet : reste 150 USD, soit 435000 FC' GET '/api/v1/paiements/guichet?matricule={{matricule}}' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Reste 150.00 USD = 435000.00 FC' "var m = j.frais.filter(function (x) { return x.categorie === 'MINERVAL'; })[0]; pm.expect(m.reste).to.eql('150.00'); pm.expect(m.resteAutreDevise.devise).to.eql('FC'); pm.expect(m.resteAutreDevise.montant).to.eql('435000.00');")
    )

$lot += Req 'D. Minerval USD et FC' '22 - Minerval : 100000 FC (converti au taux du jour)' POST '/api/v1/paiements' `
    -Entetes (Cle 'min3') -Corps (Corps 'fraisMinervalId' 100000 'FC' 'ESPECES') `
    -Tests @(
        (T-Statut 201),
        (T-Verif 'Recu en FC, credite 34.48 USD, taux enregistre' "pm.expect(j.devise).to.eql('FC'); pm.expect(j.montant).to.eql('100000.00'); pm.expect(j.deviseFrais).to.eql('USD'); pm.expect(j.montantFrais).to.eql('34.48'); pm.expect(j.taux).to.eql('2900.000000');")
    )

$lot += Req 'D. Minerval USD et FC' '23 - Guichet : reste 115.52 USD, soit 335008 FC (arrondi vers le haut)' GET '/api/v1/paiements/guichet?matricule={{matricule}}' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Reste 115.52 USD = 335008.00 FC' "var m = j.frais.filter(function (x) { return x.categorie === 'MINERVAL'; })[0]; pm.expect(m.reste).to.eql('115.52'); pm.expect(m.resteAutreDevise.montant).to.eql('335008.00');"),
        "if (j) { var m = j.frais.filter(function (x) { return x.categorie === 'MINERVAL'; })[0]; pm.environment.set('resteFc', m.resteAutreDevise.montant); }"
    )

$lot += Req 'D. Minerval USD et FC' '24 - Payer exactement ce montant en FC solde le minerval' POST '/api/v1/paiements' `
    -Entetes (Cle 'min4') -Corps (Corps 'fraisMinervalId' '{{resteFc}}' 'FC' 'ESPECES') `
    -Tests @( (T-Statut 201), (T-Verif 'Credite 115.52 USD' "pm.expect(j.montantFrais).to.eql('115.52');") )

$lot += Req 'D. Minerval USD et FC' '25 - Guichet : minerval solde' GET '/api/v1/paiements/guichet?matricule={{matricule}}' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Reste 0, soldee, plus rien a demander' "var m = j.frais.filter(function (x) { return x.categorie === 'MINERVAL'; })[0]; pm.expect(m.reste).to.eql('0.00'); pm.expect(m.etat).to.eql('SOLDEE'); pm.expect(m.resteAutreDevise).to.eql(null); pm.expect(m.prochaineEcheance).to.eql(null);")
    )

# ---------- E. TOLERANCE DARRONDI (frais en FC paye en USD) ----------
$lot += Req 'E. Tolerance darrondi' '26 - Frais internet (20000 FC) paye 10 USD = 29000 FC : trop = 409' POST '/api/v1/paiements' `
    -Entetes (Cle 'net1') -Corps (Corps 'fraisInternetId' 10 'USD' 'ESPECES') `
    -Tests @( (T-Statut 409), (T-Verif 'Message : montant exact en FC et en USD' "pm.expect(j.message).to.include('20000.00 FC');") )

$lot += Req 'E. Tolerance darrondi' '27 - 7 USD = 20300 FC : ecart de 300 FC accepte, frais credite de 20000 FC' POST '/api/v1/paiements' `
    -Entetes (Cle 'net2') -Corps (Corps 'fraisInternetId' 7 'USD' 'ESPECES') `
    -Tests @(
        (T-Statut 201),
        (T-Verif 'Recu 7 USD, credite exactement 20000 FC' "pm.expect(j.montant).to.eql('7.00'); pm.expect(j.devise).to.eql('USD'); pm.expect(j.deviseFrais).to.eql('FC'); pm.expect(j.montantFrais).to.eql('20000.00');")
    )

# ---------- F. BANQUE, MOBILE MONEY, VALIDATION, ANNULATION ----------
$lot += Req 'F. Banque et mobile money' '28 - Les comptes bancaires en USD' GET '/api/v1/comptes-bancaires?devise=USD&actif=true' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('compteUsdId', j.donnees[0].id); }" )

$lot += Req 'F. Banque et mobile money' '29 - Banque sans numero de bordereau = 400' POST '/api/v1/paiements' `
    -Entetes (Cle 'bq0') -Corps (Corps 'fraisLaboId' 40 'USD' 'BANQUE' @{ compteBancaireId = '{{compteUsdId}}' }) -Tests @( (T-Statut 400) )

$lot += Req 'F. Banque et mobile money' '30 - Banque sans compte = 400' POST '/api/v1/paiements' `
    -Entetes (Cle 'bq1') -Corps (Corps 'fraisLaboId' 40 'USD' 'BANQUE' @{ reference = 'BORD-{{suffixe}}' }) -Tests @( (T-Statut 400) )

$lot += Req 'F. Banque et mobile money' '31 - Compte en USD mais paiement en FC = 400' POST '/api/v1/paiements' `
    -Entetes (Cle 'bq2') -Corps (Corps 'fraisLaboId' 100000 'FC' 'BANQUE' @{ reference = 'BORD-{{suffixe}}'; compteBancaireId = '{{compteUsdId}}' }) `
    -Tests @( (T-Statut 400), (T-Verif 'Message : devise' "pm.expect(j.message).to.include('devise');") )

$lot += Req 'F. Banque et mobile money' '32 - Especes avec reference = 400' POST '/api/v1/paiements' `
    -Entetes (Cle 'esp0') -Corps (Corps 'fraisLaboId' 40 'USD' 'ESPECES' @{ reference = 'XYZ12345' }) -Tests @( (T-Statut 400) )

$lot += Req 'F. Banque et mobile money' '33 - Depot bancaire de 40 USD : EN ATTENTE de verification' POST '/api/v1/paiements' `
    -Entetes (Cle 'bq3') -Corps (Corps 'fraisLaboId' 40 'USD' 'BANQUE' @{ reference = 'BORD-{{suffixe}}'; compteBancaireId = '{{compteUsdId}}' }) `
    -Tests @(
        (T-Statut 201),
        (T-Verif 'En attente, compte avec numero masque' "pm.expect(j.statut).to.eql('EN_ATTENTE'); pm.expect(j.valideLe).to.eql(null); pm.expect(j.compteBancaire.numero).to.match(/^[*]{4}/);"),
        (T-Garder 'paiementBanqueId' 'j.id')
    )

$lot += Req 'F. Banque et mobile money' '34 - Meme bordereau avec une autre cle = 409' POST '/api/v1/paiements' `
    -Entetes (Cle 'bq4') -Corps (Corps 'fraisLaboId' 40 'USD' 'BANQUE' @{ reference = 'BORD-{{suffixe}}'; compteBancaireId = '{{compteUsdId}}' }) -Tests @( (T-Statut 409) )

$lot += Req 'F. Banque et mobile money' '35 - Une somme en attente reserve le frais : un second paiement du meme frais = 409' POST '/api/v1/paiements' `
    -Entetes (Cle 'esp1') -Corps (Corps 'fraisLaboId' 40 'USD' 'ESPECES') -Tests @( (T-Statut 409) )

$lot += Req 'F. Banque et mobile money' '36 - Mes entrees du jour : le depot est en attente, pas encore en caisse' GET '/api/v1/paiements/mes-entrees-du-jour' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Le depot attend sa verification' "var ids = j.enAttente.paiements.map(function (p) { return p.id; }); pm.expect(ids).to.include(pm.environment.get('paiementBanqueId'));")
    )

$lot += Req 'F. Banque et mobile money' '37 - Valider le depot' POST '/api/v1/paiements/{{paiementBanqueId}}/valider' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Valide' "pm.expect(j.statut).to.eql('VALIDE'); pm.expect(j.valideLe).to.be.a('string');")
    )

$lot += Req 'F. Banque et mobile money' '38 - Valider une seconde fois = 409' POST '/api/v1/paiements/{{paiementBanqueId}}/valider' -Tests @( (T-Statut 409) )

$lot += Req 'F. Banque et mobile money' '39 - Mobile money : 5 USD, EN ATTENTE' POST '/api/v1/paiements' `
    -Entetes (Cle 'mm1') -Corps (Corps 'fraisCarteId' 5 'USD' 'MOBILE_MONEY' @{ reference = 'MP-{{suffixe}}' }) `
    -Tests @( (T-Statut 201), (T-Verif 'En attente' "pm.expect(j.statut).to.eql('EN_ATTENTE');"), (T-Garder 'paiementMobileId' 'j.id') )

$lot += Req 'F. Banque et mobile money' '40 - Annuler avec un motif trop court = 400' POST '/api/v1/paiements/{{paiementMobileId}}/annuler' `
    -Corps @{ motif = 'erreur' } -Tests @( (T-Statut 400) )

$lot += Req 'F. Banque et mobile money' '41 - Annuler un paiement en attente' POST '/api/v1/paiements/{{paiementMobileId}}/annuler' `
    -Corps @{ motif = 'Transaction non recue par la banque' } `
    -Tests @( (T-Statut 200), (T-Verif 'Annule, motif conserve' "pm.expect(j.statut).to.eql('ANNULE'); pm.expect(j.motifAnnulation).to.include('non recue');") )

$lot += Req 'F. Banque et mobile money' '42 - Annuler une seconde fois = 409' POST '/api/v1/paiements/{{paiementMobileId}}/annuler' `
    -Corps @{ motif = 'Transaction non recue par la banque' } -Tests @( (T-Statut 409) )

$lot += Req 'F. Banque et mobile money' '43 - Le Budget ne peut pas annuler un paiement VALIDE = 409' POST '/api/v1/paiements/{{paiementBanqueId}}/annuler' `
    -Corps @{ motif = 'Tentative de suppression' } -Tests @( (T-Statut 409), (T-Verif 'Renvoie vers le Super Admin' "pm.expect(j.message).to.include('Super Admin');") )

$lot += Req 'F. Banque et mobile money' '44 - Le Budget ne peut pas utiliser la route du Super Admin = 403' POST '/api/v1/paiements/{{paiementBanqueId}}/annulation-validee' `
    -Corps @{ motif = 'Tentative de suppression' } -Tests @( (T-Statut 403) )

$lot += Req 'F. Banque et mobile money' '45 - Mes entrees du jour : totaux par devise et par mode' GET '/api/v1/paiements/mes-entrees-du-jour' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Au moins 247 USD et 435008 FC encaisses aujourdhui' "var u = j.parDevise.filter(function (d) { return d.devise === 'USD'; })[0]; var f = j.parDevise.filter(function (d) { return d.devise === 'FC'; })[0]; pm.expect(Number(u.net)).to.be.at.least(247); pm.expect(Number(f.net)).to.be.at.least(435008);"),
        (T-Verif 'Les especes et la banque sont comptees separement' "var modes = j.totaux.map(function (t) { return t.mode; }); pm.expect(modes).to.include.members(['ESPECES', 'BANQUE']);"),
        (T-Verif 'Les lignes viennent du journal de caisse' "pm.expect(j.lignes.filter(function (l) { return l.sens === 'ENTREE' && l.type === 'ENCAISSEMENT'; }).length).to.be.at.least(7);")
    )

# ---------- G. SUPER ADMIN : annulation dun paiement valide, contre-passation ----------
$lot += Connexion 'G. Super Admin et journal' 'sa' 'superadmin' '46'

$lot += Req 'G. Super Admin et journal' '47 - Identifiant de lInstitut DEMO-LOCAL' GET '/api/v1/instituts?q=DEMO-LOCAL' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('institutDemoId', String(j.donnees[0].id)); }" )

$lot += Req 'G. Super Admin et journal' '48 - Annuler le depot VALIDE (ligne inverse dans le journal)' POST '/api/v1/paiements/{{paiementBanqueId}}/annulation-validee' `
    -Entetes $hDemo -Corps @{ motif = 'Bordereau finalement rejete par la banque' } `
    -Tests @( (T-Statut 200), (T-Verif 'Annule' "pm.expect(j.statut).to.eql('ANNULE'); pm.expect(j.annulePar).to.be.a('string');") )

$lot += Req 'G. Super Admin et journal' '49 - Annuler une seconde fois = 409' POST '/api/v1/paiements/{{paiementBanqueId}}/annulation-validee' `
    -Entetes $hDemo -Corps @{ motif = 'Bordereau finalement rejete par la banque' } -Tests @( (T-Statut 409) )

$lot += Req 'G. Super Admin et journal' '50 - Annuler un paiement qui nest pas valide par cette route = 409' POST '/api/v1/paiements/{{paiementMobileId}}/annulation-validee' `
    -Entetes $hDemo -Corps @{ motif = 'Deja annule precedemment' } -Tests @( (T-Statut 409) )

$lot += Connexion 'G. Super Admin et journal' 'dg' 'dg.demo' '51'

$lot += Req 'G. Super Admin et journal' '52 - Journal du jour (DG) : entrees ET annulation' GET '/api/v1/paiements/journal-du-jour' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Encaissements et contre-passation' "var types = j.lignes.map(function (l) { return l.type; }); pm.expect(types).to.include('ENCAISSEMENT'); pm.expect(types).to.include('ANNULATION_ENCAISSEMENT');"),
        (T-Verif 'Une annulation est une SORTIE' "var a = j.lignes.filter(function (l) { return l.type === 'ANNULATION_ENCAISSEMENT'; })[0]; pm.expect(a.sens).to.eql('SORTIE');"),
        (T-Verif 'Totaux par devise presents' "pm.expect(j.parDevise.length).to.be.above(0);")
    )

$lot += Req 'G. Super Admin et journal' '53 - Journal dune date passee : vide' GET '/api/v1/paiements/journal-du-jour?date=2020-01-01' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Aucune ligne' "pm.expect(j.lignes.length).to.eql(0); pm.expect(j.totaux.length).to.eql(0);") )

$lot += Req 'G. Super Admin et journal' '54 - Date invalide = 400' GET '/api/v1/paiements/journal-du-jour?date=hier' -Entetes $hDemo -Tests @( (T-Statut 400) )

$lot += Req 'G. Super Admin et journal' '55 - Situation COMPLETE (DG) : par frais, totaux, historique' GET '/api/v1/paiements/situation/{{etuId}}' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Inscription et minerval soldes' "var f = j.frais; var i = f.filter(function (x) { return x.categorie === 'INSCRIPTION'; })[0]; var m = f.filter(function (x) { return x.categorie === 'MINERVAL'; })[0]; pm.expect(i.etat).to.eql('SOLDEE'); pm.expect(m.etat).to.eql('SOLDEE'); pm.expect(m.paye).to.eql('300.00'); pm.expect(m.retard).to.eql('0.00');"),
        (T-Verif 'Le minerval garde ses 3 tranches' "var m = j.frais.filter(function (x) { return x.categorie === 'MINERVAL'; })[0]; pm.expect(m.lignes.length).to.eql(3); pm.expect(m.lignes[0].reste).to.eql('0.00');"),
        (T-Verif 'Le labo redevient a payer apres lannulation' "var l = j.frais.filter(function (x) { return x.libelle === 'Frais de laboratoire'; })[0]; pm.expect(l.reste).to.eql('40.00'); pm.expect(l.paye).to.eql('0.00');"),
        (T-Verif 'Totaux par nature et devise' "pm.expect(j.totaux.length).to.be.above(1); pm.expect(j.totaux[0]).to.have.property('reste');"),
        (T-Verif 'Historique complet, avec les paiements annules' "pm.expect(j.historique.length).to.be.at.least(9); var st = j.historique.map(function (p) { return p.statut; }); pm.expect(st).to.include('ANNULE'); pm.expect(st).to.include('VALIDE');")
    )

$lot += Req 'G. Super Admin et journal' '56 - Detail dun paiement : taux et montant converti' GET '/api/v1/paiements/{{paiementInscId}}' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Detail' "pm.expect(j.montantFrais).to.eql('50.00'); pm.expect(j.mode).to.eql('ESPECES');") )

# ---------- H. ROLES ----------
$lot += Req 'H. Roles' '57 - Le SGAC LIT la liste des paiements de letudiant' GET '/api/v1/paiements?q={{matricule}}&limite=50' `
    -Avant (Restaurer 'sgac') `
    -Tests @( (T-Statut 200), (T-Verif 'Au moins 9 paiements' "pm.expect(j.pagination.total).to.be.at.least(9);") )

$lot += Req 'H. Roles' '58 - Filtre : paiements ANNULES de cet etudiant' GET '/api/v1/paiements?q={{matricule}}&statut=ANNULE' `
    -Tests @( (T-Statut 200), (T-Verif 'Exactement 2 annules' "pm.expect(j.pagination.total).to.eql(2); pm.expect(j.donnees.every(function (p) { return p.statut === 'ANNULE'; })).to.eql(true);") )

$lot += Req 'H. Roles' '59 - Le SGAC ne peut PAS enregistrer un paiement = 403' POST '/api/v1/paiements' `
    -Entetes (Cle 'sg1') -Corps (Corps 'fraisLaboId' 40 'USD' 'ESPECES') -Tests @( (T-Statut 403) )

$lot += Req 'H. Roles' '60 - Le SGAC ne peut PAS valider = 403' POST '/api/v1/paiements/{{paiementBanqueId}}/valider' -Tests @( (T-Statut 403) )

$lot += Req 'H. Roles' '61 - Le SGAC na pas dentrees personnelles = 403' GET '/api/v1/paiements/mes-entrees-du-jour' -Tests @( (T-Statut 403) )

$lot += Req 'H. Roles' '62 - Le SGAC voit le guichet' GET '/api/v1/paiements/guichet?matricule={{matricule}}' -Tests @( (T-Statut 200) )

$lot += Req 'H. Roles' '63 - Le Budget ne voit PAS la liste des paiements = 403' GET '/api/v1/paiements' `
    -Avant (Restaurer 'budget') -Tests @( (T-Statut 403) )

$lot += Req 'H. Roles' '64 - Le Budget ne voit PAS la situation complete = 403' GET '/api/v1/paiements/situation/{{etuId}}' -Tests @( (T-Statut 403) )

$lot += Req 'H. Roles' '65 - Le Budget ne voit PAS le journal de linstitution = 403' GET '/api/v1/paiements/journal-du-jour' -Tests @( (T-Statut 403) )

$lot += Req 'H. Roles' '66 - Le Budget ne voit PAS le detail dun paiement = 403' GET '/api/v1/paiements/{{paiementInscId}}' -Tests @( (T-Statut 403) )

$lot += Req 'H. Roles' '67 - SANS jeton = 401' GET '/api/v1/paiements/guichet?matricule={{matricule}}' -SansAuth -Tests @( (T-Statut 401) )

# ---------- I. ISOLATION ENTRE INSTITUTS ----------
$lot += Connexion 'I. Isolation' 'demobBudget' 'budget.demob' '68'

$lot += Req 'I. Isolation' '69 - Guichet : letudiant dun autre institut = 404' GET '/api/v1/paiements/guichet?matricule={{matricule}}' -Tests @( (T-Statut 404) )

$lot += Req 'I. Isolation' '70 - Enregistrer un paiement pour cet etudiant = 404' POST '/api/v1/paiements' `
    -Entetes (Cle 'ob1') -Corps (Corps 'fraisLaboId' 40 'USD' 'ESPECES') -Tests @( (T-Statut 404) )

$lot += Req 'I. Isolation' '71 - Valider le paiement dun autre institut = 404' POST '/api/v1/paiements/{{paiementBanqueId}}/valider' -Tests @( (T-Statut 404) )

$lot += Req 'I. Isolation' '72 - Annuler le paiement dun autre institut = 404' POST '/api/v1/paiements/{{paiementMobileId}}/annuler' `
    -Corps @{ motif = 'Tentative depuis un autre institut' } -Tests @( (T-Statut 404) )

$lot += Req 'I. Isolation' '73 - Ses entrees du jour ne contiennent rien de DEMO-LOCAL' GET '/api/v1/paiements/mes-entrees-du-jour' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Aucun paiement de DEMO-LOCAL' "var ids = j.enAttente.paiements.map(function (p) { return p.id; }); pm.expect(ids).to.not.include(pm.environment.get('paiementBanqueId')); pm.expect(j.lignes.filter(function (l) { return l.paiement && l.paiement.matricule === pm.environment.get('matricule'); }).length).to.eql(0);")
    )

Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B6c (paiements, guichet, journal de caisse)' -Requetes $lot -Sortie 'postman/B6c-Paiements.postman_collection.json'