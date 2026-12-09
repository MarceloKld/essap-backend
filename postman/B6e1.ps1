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
function Cle($nom) { @{ 'Idempotency-Key' = "$nom-{{suffixe}}" } }

$base = @{ categorieId = '{{catFournituresId}}'; libelle = 'Ramettes papier A4'; beneficiaire = 'Papeterie Centrale'; montant = 120; devise = 'USD'; mode = 'ESPECES'; reference = 'FACT-{{suffixe}}' }
function Variante($changements) {
    $copie = $base.Clone()
    foreach ($k in $changements.Keys) { $copie[$k] = $changements[$k] }
    return $copie
}
$dAutre   = Variante @{ montant = 121 }
$dNegatif = Variante @{ montant = -5; reference = 'NEG-{{suffixe}}' }
$dDecim   = Variante @{ montant = 10.123; reference = 'DEC-{{suffixe}}' }
$dEur     = Variante @{ devise = 'EUR'; reference = 'EUR-{{suffixe}}' }
$dFutur   = Variante @{ dateDepense = '2099-01-01'; reference = 'FUT-{{suffixe}}' }
$dCateg   = Variante @{ categorieId = 999999; reference = 'CAT-{{suffixe}}' }
$dBqSans  = Variante @{ mode = 'BANQUE'; reference = 'BQ1-{{suffixe}}' }
$dEspCpt  = Variante @{ compteBancaireId = '{{compteUsdId}}'; reference = 'EC1-{{suffixe}}' }
$dBqFc    = Variante @{ mode = 'BANQUE'; compteBancaireId = '{{compteFcId}}'; reference = 'BQ2-{{suffixe}}' }
$dMmSans  = Variante @{ mode = 'MOBILE_MONEY'; reference = $null }; $dMmSans.Remove('reference')
$dFc      = Variante @{ montant = 500000; devise = 'FC'; mode = 'MOBILE_MONEY'; reference = 'OM-{{suffixe}}'; beneficiaire = 'Transport Express'; libelle = 'Deplacement fournisseur'; categorieId = '{{catAutresId}}' }
$dBanque  = Variante @{ montant = 300; mode = 'BANQUE'; compteBancaireId = '{{compteUsdId}}'; reference = 'VIR-{{suffixe}}'; beneficiaire = 'Bailleur Immo'; libelle = 'Loyer de decembre'; categorieId = '{{catLoyerId}}' }
$dPetite  = Variante @{ montant = 10; beneficiaire = 'Petite caisse'; libelle = 'Divers'; categorieId = '{{catAutresId}}' }; $dPetite.Remove('reference')
$dInactive = Variante @{ categorieId = '{{catTestId}}'; reference = 'INA-{{suffixe}}' }

# ---------- A. PREPARATION ----------
$lot += Connexion 'A. Preparation' 'budget' 'budget.demo' '01'

$lot += Req 'A. Preparation' '02 - Les categories par defaut' GET '/api/v1/depenses/categories' `
    -Avant @( "pm.environment.set('suffixe', String(Date.now()).slice(-8));" ) `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Neuf categories au moins, dont Fournitures, Salaires, Loyer' "var l = j.map(function (c) { return c.libelle; }); pm.expect(j.length).to.be.at.least(9); pm.expect(l).to.include.members(['Fournitures', 'Salaires et primes', 'Loyer et charges', 'Autres']);"),
        "if (j) { var f = j.filter(function (c) { return c.libelle === 'Fournitures'; })[0]; var l = j.filter(function (c) { return c.libelle === 'Loyer et charges'; })[0]; var a = j.filter(function (c) { return c.libelle === 'Autres'; })[0]; pm.environment.set('catFournituresId', String(f.id)); pm.environment.set('catLoyerId', String(l.id)); pm.environment.set('catAutresId', String(a.id)); }"
    )

$lot += Req 'A. Preparation' '03 - Un compte bancaire en USD' GET '/api/v1/comptes-bancaires?devise=USD&actif=true' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('compteUsdId', j.donnees[0].id); }" )

$lot += Req 'A. Preparation' '04 - Un compte bancaire en FC' GET '/api/v1/comptes-bancaires?devise=FC&actif=true' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('compteFcId', j.donnees[0].id); }" )

# ---------- B. ENREGISTRER UNE DEPENSE ----------
$lot += Req 'B. Enregistrer une depense' '05 - Fournitures : 120 USD en especes' POST '/api/v1/depenses' `
    -Entetes (Cle 'd1') -Corps $base `
    -Tests @(
        (T-Statut 201),
        (T-Verif 'En attente, 120.00 USD, categorie Fournitures' "pm.expect(j.statut).to.eql('EN_ATTENTE'); pm.expect(j.montant).to.eql('120.00'); pm.expect(j.devise).to.eql('USD'); pm.expect(j.categorie.libelle).to.eql('Fournitures'); pm.expect(j.dejaEnregistree).to.eql(false);"),
        (T-Verif 'Pas encore validee, pas de compte' "pm.expect(j.valideLe).to.eql(null); pm.expect(j.compteBancaire).to.eql(null);"),
        (T-Garder 'depenseId' 'j.id')
    )

$lot += Req 'B. Enregistrer une depense' '06 - Double-clic (meme envoi) : 200, meme depense' POST '/api/v1/depenses' `
    -Entetes (Cle 'd1') -Corps $base `
    -Tests @( (T-Statut 200), (T-Verif 'Meme depense' "pm.expect(j.id).to.eql(pm.environment.get('depenseId')); pm.expect(j.dejaEnregistree).to.eql(true);") )

$lot += Req 'B. Enregistrer une depense' '07 - Meme cle pour une AUTRE demande = 409' POST '/api/v1/depenses' `
    -Entetes (Cle 'd1') -Corps $dAutre -Tests @( (T-Statut 409) )

$lot += Req 'B. Enregistrer une depense' '08 - Meme facture, meme beneficiaire, autre cle = 409' POST '/api/v1/depenses' `
    -Entetes (Cle 'd2') -Corps $base -Tests @( (T-Statut 409), (T-Verif 'Message : reference' "pm.expect(j.message).to.include('référence');") )

$lot += Req 'B. Enregistrer une depense' '09 - Sans Idempotency-Key = 400' POST '/api/v1/depenses' `
    -Corps $dAutre -Tests @( (T-Statut 400), (T-Verif 'Message : Idempotency-Key' "pm.expect(j.message).to.include('Idempotency-Key');") )

$lot += Req 'B. Enregistrer une depense' '10 - Montant negatif = 400' POST '/api/v1/depenses' -Entetes (Cle 'd3') -Corps $dNegatif -Tests @( (T-Statut 400) )
$lot += Req 'B. Enregistrer une depense' '11 - Trois decimales = 400' POST '/api/v1/depenses' -Entetes (Cle 'd4') -Corps $dDecim -Tests @( (T-Statut 400) )
$lot += Req 'B. Enregistrer une depense' '12 - Devise EUR = 400' POST '/api/v1/depenses' -Entetes (Cle 'd5') -Corps $dEur -Tests @( (T-Statut 400) )
$lot += Req 'B. Enregistrer une depense' '13 - Date dans le futur = 400' POST '/api/v1/depenses' -Entetes (Cle 'd6') -Corps $dFutur -Tests @( (T-Statut 400) )
$lot += Req 'B. Enregistrer une depense' '14 - Categorie inconnue = 400' POST '/api/v1/depenses' -Entetes (Cle 'd7') -Corps $dCateg -Tests @( (T-Statut 400) )
$lot += Req 'B. Enregistrer une depense' '15 - Banque sans compte = 400' POST '/api/v1/depenses' -Entetes (Cle 'd8') -Corps $dBqSans -Tests @( (T-Statut 400) )
$lot += Req 'B. Enregistrer une depense' '16 - Especes avec un compte bancaire = 400' POST '/api/v1/depenses' -Entetes (Cle 'd9') -Corps $dEspCpt -Tests @( (T-Statut 400) )

$lot += Req 'B. Enregistrer une depense' '17 - Compte en FC pour une depense en USD = 400' POST '/api/v1/depenses' `
    -Entetes (Cle 'd10') -Corps $dBqFc -Tests @( (T-Statut 400), (T-Verif 'Message : devise' "pm.expect(j.message).to.include('devise');") )

$lot += Req 'B. Enregistrer une depense' '18 - Mobile money sans reference = 400' POST '/api/v1/depenses' -Entetes (Cle 'd11') -Corps $dMmSans -Tests @( (T-Statut 400) )

$lot += Req 'B. Enregistrer une depense' '19 - Depense en FC par mobile money' POST '/api/v1/depenses' `
    -Entetes (Cle 'd12') -Corps $dFc `
    -Tests @(
        (T-Statut 201),
        (T-Verif '500000.00 FC, mobile money' "pm.expect(j.montant).to.eql('500000.00'); pm.expect(j.devise).to.eql('FC'); pm.expect(j.mode).to.eql('MOBILE_MONEY');"),
        (T-Garder 'depenseFcId' 'j.id')
    )

$lot += Req 'B. Enregistrer une depense' '20 - Loyer de 300 USD par banque : compte masque' POST '/api/v1/depenses' `
    -Entetes (Cle 'd13') -Corps $dBanque `
    -Tests @(
        (T-Statut 201),
        (T-Verif 'Compte bancaire avec numero masque' "pm.expect(j.compteBancaire.numero).to.match(/^[*]{4}/); pm.expect(j.mode).to.eql('BANQUE');"),
        (T-Garder 'depenseBanqueId' 'j.id')
    )

$lot += Req 'B. Enregistrer une depense' '21 - Petite depense de 10 USD sans piece' POST '/api/v1/depenses' `
    -Entetes (Cle 'd14') -Corps $dPetite `
    -Tests @( (T-Statut 201), (T-Verif 'Sans reference' "pm.expect(j.reference).to.eql(null);"), (T-Garder 'depensePetiteId' 'j.id') )

# ---------- C. LE BUDGET ----------
$lot += Req 'C. Vue du Budget' '22 - Mes depenses : les 4 sont en attente' GET '/api/v1/depenses/mes-depenses' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Au moins 4 en attente, toutes dans la liste du jour' "pm.expect(j.enAttente.length).to.be.at.least(4); var ids = j.duJour.map(function (d) { return d.id; }); pm.expect(ids).to.include.members([pm.environment.get('depenseId'), pm.environment.get('depenseFcId'), pm.environment.get('depenseBanqueId')]);")
    )

$lot += Req 'C. Vue du Budget' '23 - Le Budget ne peut PAS valider = 403' POST '/api/v1/depenses/{{depenseId}}/valider' -Tests @( (T-Statut 403) )
$lot += Req 'C. Vue du Budget' '24 - Le Budget ne voit PAS la liste generale = 403' GET '/api/v1/depenses' -Tests @( (T-Statut 403) )
$lot += Req 'C. Vue du Budget' '25 - Le Budget ne cree PAS de categorie = 403' POST '/api/v1/depenses/categories' -Corps @{ libelle = 'Pirate' } -Tests @( (T-Statut 403) )

$lot += Req 'C. Vue du Budget' '26 - Annuler avec un motif trop court = 400' POST '/api/v1/depenses/{{depensePetiteId}}/annuler' `
    -Corps @{ motif = 'court' } -Tests @( (T-Statut 400) )

$lot += Req 'C. Vue du Budget' '27 - Annuler SA depense en attente' POST '/api/v1/depenses/{{depensePetiteId}}/annuler' `
    -Corps @{ motif = 'Saisie en double par erreur' } `
    -Tests @( (T-Statut 200), (T-Verif 'Annulee, motif conserve' "pm.expect(j.statut).to.eql('ANNULEE'); pm.expect(j.motifAnnulation).to.include('double');") )

$lot += Req 'C. Vue du Budget' '28 - Annuler une seconde fois = 409' POST '/api/v1/depenses/{{depensePetiteId}}/annuler' `
    -Corps @{ motif = 'Saisie en double par erreur' } -Tests @( (T-Statut 409) )

# ---------- D. LE DG VALIDE OU REFUSE ----------
$lot += Connexion 'D. Validation par le DG' 'dg' 'dg.demo' '29'

$lot += Req 'D. Validation par le DG' '30 - Identifiant de lInstitut DEMO-LOCAL' GET '/api/v1/instituts?q=DEMO-LOCAL' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('institutDemoId', String(j.donnees[0].id)); }" )

$lot += Req 'D. Validation par le DG' '31 - Le badge : depenses en attente, par devise' GET '/api/v1/depenses/resume' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Au moins 3 en attente, USD et FC separes' "pm.expect(j.enAttente).to.be.at.least(3); var d = j.parDevise.map(function (x) { return x.devise; }); pm.expect(d).to.include.members(['USD', 'FC']);")
    )

$lot += Req 'D. Validation par le DG' '32 - Retrouver la depense par sa facture' GET '/api/v1/depenses?statut=EN_ATTENTE&q=FACT-{{suffixe}}' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Exactement une' "pm.expect(j.pagination.total).to.eql(1); pm.expect(j.donnees[0].id).to.eql(pm.environment.get('depenseId'));") )

$lot += Req 'D. Validation par le DG' '33 - Detail dune depense' GET '/api/v1/depenses/{{depenseId}}' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Beneficiaire et piece' "pm.expect(j.beneficiaire).to.eql('Papeterie Centrale'); pm.expect(j.reference).to.eql('FACT-' + pm.environment.get('suffixe'));") )

$lot += Req 'D. Validation par le DG' '34 - Valider la depense' POST '/api/v1/depenses/{{depenseId}}/valider' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Validee, par un identifiant' "pm.expect(j.statut).to.eql('VALIDEE'); pm.expect(j.validePar).to.be.a('string'); pm.expect(j.valideLe).to.be.a('string');") )

$lot += Req 'D. Validation par le DG' '35 - Le journal de caisse contient la SORTIE' GET '/api/v1/paiements/journal-du-jour' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Une ligne DEPENSE de 120.00 USD en especes, en SORTIE' "var l = j.lignes.filter(function (x) { return x.type === 'DEPENSE' && x.montant === '120.00' && x.devise === 'USD' && x.mode === 'ESPECES'; }); pm.expect(l.length).to.be.at.least(1); pm.expect(l[0].sens).to.eql('SORTIE'); pm.expect(l[0].paiement).to.eql(null);")
    )

$lot += Req 'D. Validation par le DG' '36 - Valider une seconde fois = 409' POST '/api/v1/depenses/{{depenseId}}/valider' -Entetes $hDemo -Tests @( (T-Statut 409) )

$lot += Req 'D. Validation par le DG' '37 - Refuser avec un motif trop court = 400' POST '/api/v1/depenses/{{depenseFcId}}/refuser' `
    -Entetes $hDemo -Corps @{ motif = 'non' } -Tests @( (T-Statut 400) )

$lot += Req 'D. Validation par le DG' '38 - Refuser avec un motif' POST '/api/v1/depenses/{{depenseFcId}}/refuser' `
    -Entetes $hDemo -Corps @{ motif = 'Deplacement non autorise par la direction' } `
    -Tests @( (T-Statut 200), (T-Verif 'Refusee, motif conserve' "pm.expect(j.statut).to.eql('REFUSEE'); pm.expect(j.motifRefus).to.include('non autorise');") )

$lot += Req 'D. Validation par le DG' '39 - Refuser une seconde fois = 409' POST '/api/v1/depenses/{{depenseFcId}}/refuser' `
    -Entetes $hDemo -Corps @{ motif = 'Deplacement non autorise par la direction' } -Tests @( (T-Statut 409) )

$lot += Req 'D. Validation par le DG' '40 - Valider une depense refusee = 409' POST '/api/v1/depenses/{{depenseFcId}}/valider' -Entetes $hDemo -Tests @( (T-Statut 409) )

$lot += Req 'D. Validation par le DG' '41 - Valider le loyer (banque)' POST '/api/v1/depenses/{{depenseBanqueId}}/valider' `
    -Entetes $hDemo -Tests @( (T-Statut 200), (T-Verif 'Validee' "pm.expect(j.statut).to.eql('VALIDEE');") )

$lot += Req 'D. Validation par le DG' '42 - Le DG na pas la route du Super Admin = 403' POST '/api/v1/depenses/{{depenseBanqueId}}/annulation-validee' `
    -Entetes $hDemo -Corps @{ motif = 'Tentative dannulation par le DG' } -Tests @( (T-Statut 403) )

# ---------- E. ANNULATION PAR LE SUPER ADMIN ----------
$lot += Connexion 'E. Annulation par le Super Admin' 'sa' 'superadmin' '43'

$lot += Req 'E. Annulation par le Super Admin' '44 - Annuler le loyer VALIDE (ligne inverse)' POST '/api/v1/depenses/{{depenseBanqueId}}/annulation-validee' `
    -Entetes $hDemo -Corps @{ motif = 'Loyer paye deux fois, erreur de saisie' } `
    -Tests @( (T-Statut 200), (T-Verif 'Annulee' "pm.expect(j.statut).to.eql('ANNULEE'); pm.expect(j.annulePar).to.be.a('string');") )

$lot += Req 'E. Annulation par le Super Admin' '45 - Annuler une seconde fois = 409' POST '/api/v1/depenses/{{depenseBanqueId}}/annulation-validee' `
    -Entetes $hDemo -Corps @{ motif = 'Loyer paye deux fois, erreur de saisie' } -Tests @( (T-Statut 409) )

$lot += Req 'E. Annulation par le Super Admin' '46 - Cette route ne sapplique pas a une depense refusee = 409' POST '/api/v1/depenses/{{depenseFcId}}/annulation-validee' `
    -Entetes $hDemo -Corps @{ motif = 'Tentative sur une depense refusee' } -Tests @( (T-Statut 409) )

$lot += Req 'E. Annulation par le Super Admin' '47 - Le journal contient la ligne INVERSE (entree)' GET '/api/v1/paiements/journal-du-jour' `
    -Avant (Restaurer 'dg') -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Une ENTREE ANNULATION_DEPENSE de 300.00 USD par banque' "var l = j.lignes.filter(function (x) { return x.type === 'ANNULATION_DEPENSE' && x.montant === '300.00' && x.mode === 'BANQUE'; }); pm.expect(l.length).to.be.at.least(1); pm.expect(l[0].sens).to.eql('ENTREE');"),
        (T-Verif 'La sortie du loyer, elle, est toujours la' "var s = j.lignes.filter(function (x) { return x.type === 'DEPENSE' && x.montant === '300.00' && x.mode === 'BANQUE'; }); pm.expect(s.length).to.be.at.least(1);")
    )

$lot += Req 'E. Annulation par le Super Admin' '48 - Le Budget ne peut pas annuler une depense VALIDEE = 409' POST '/api/v1/depenses/{{depenseId}}/annuler' `
    -Avant (Restaurer 'budget') -Corps @{ motif = 'Tentative dannulation par le Budget' } `
    -Tests @( (T-Statut 409), (T-Verif 'Renvoie vers le Super Admin' "pm.expect(j.message).to.include('Super Admin');") )

# ---------- F. CATEGORIES ----------
$lot += Req 'F. Categories' '49 - Le DG ajoute une categorie' POST '/api/v1/depenses/categories' `
    -Avant (Restaurer 'dg') -Entetes $hDemo -Corps @{ libelle = 'Categorie test {{suffixe}}' } `
    -Tests @( (T-Statut 201), (T-Verif 'Active' "pm.expect(j.actif).to.eql(true);"), (T-Garder 'catTestId' 'j.id') )

$lot += Req 'F. Categories' '50 - Meme categorie = 409' POST '/api/v1/depenses/categories' `
    -Entetes $hDemo -Corps @{ libelle = 'Categorie test {{suffixe}}' } -Tests @( (T-Statut 409) )

$lot += Req 'F. Categories' '51 - Desactiver la categorie' PATCH '/api/v1/depenses/categories/{{catTestId}}' `
    -Entetes $hDemo -Corps @{ actif = $false } `
    -Tests @( (T-Statut 200), (T-Verif 'Inactive' "pm.expect(j.actif).to.eql(false);") )

$lot += Req 'F. Categories' '52 - Une depense dans une categorie desactivee = 400' POST '/api/v1/depenses' `
    -Avant (Restaurer 'budget') -Entetes (Cle 'd15') -Corps $dInactive -Tests @( (T-Statut 400) )

# ---------- G. LE SGAC CONSULTE ----------
$lot += Connexion 'G. Le SGAC consulte' 'sgac' 'sgac.demo' '53'

$lot += Req 'G. Le SGAC consulte' '54 - Le SGAC lit la liste' GET '/api/v1/depenses?limite=5' `
    -Tests @( (T-Statut 200), (T-Verif 'Pagination' "pm.expect(j.donnees.length).to.be.at.most(5);") )

$lot += Req 'G. Le SGAC consulte' '55 - Le SGAC lit le detail' GET '/api/v1/depenses/{{depenseId}}' `
    -Tests @( (T-Statut 200), (T-Verif 'Validee' "pm.expect(j.statut).to.eql('VALIDEE');") )

$lot += Req 'G. Le SGAC consulte' '56 - Le SGAC ne cree PAS de categorie = 403' POST '/api/v1/depenses/categories' -Corps @{ libelle = 'Pirate' } -Tests @( (T-Statut 403) )
$lot += Req 'G. Le SGAC consulte' '57 - Le SGAC ne cree PAS de depense = 403' POST '/api/v1/depenses' -Entetes (Cle 'd16') -Corps $dAutre -Tests @( (T-Statut 403) )
$lot += Req 'G. Le SGAC consulte' '58 - Le SGAC ne valide PAS = 403' POST '/api/v1/depenses/{{depenseFcId}}/valider' -Tests @( (T-Statut 403) )

# ---------- H. ISOLATION ----------
$lot += Connexion 'H. Isolation' 'demobSgac' 'sgac.demob' '59'

$lot += Req 'H. Isolation' '60 - Une depense dun autre institut = 404' GET '/api/v1/depenses/{{depenseId}}' -Tests @( (T-Statut 404) )

$lot += Req 'H. Isolation' '61 - Sa liste ne contient rien de DEMO-LOCAL' GET '/api/v1/depenses?q=FACT-{{suffixe}}' `
    -Tests @( (T-Statut 200), (T-Verif 'Aucun resultat' "pm.expect(j.pagination.total).to.eql(0);") )

$lot += Req 'H. Isolation' '62 - Identifiant de lInstitut DEMO-B (DG)' GET '/api/v1/instituts?q=DEMO-B' `
    -Avant (Restaurer 'dg') `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('institutBId', String(j.donnees[0].id)); }" )

$lot += Req 'H. Isolation' '63 - Le DG, en choisissant DEMO-B, ne valide pas une depense de DEMO-LOCAL = 404' POST '/api/v1/depenses/{{depenseId}}/valider' `
    -Entetes $hDemoB -Tests @( (T-Statut 404) )

$lot += Req 'H. Isolation' '64 - SANS jeton = 401' GET '/api/v1/depenses' -SansAuth -Tests @( (T-Statut 401) )

Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B6e-1 (depenses, validation, journal de caisse)' -Requetes $lot -Sortie 'postman/B6e1-Depenses.postman_collection.json'