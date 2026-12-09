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
$ligne2 = @( @{ devise = 'USD'; montantCompte = 100 }, @{ devise = 'FC'; montantCompte = 0 } )
$ok201ou409 = "pm.test('Statut 201 (premiere fois) ou 409 (deja fait)', function () { pm.expect([201, 409]).to.include(pm.response.code); });"

# ---------- A. PREPARATION ----------
$lot += Connexion 'A. Preparation' 'budget' 'budget.demo' '01'
$lot += Connexion 'A. Preparation' 'dg' 'dg.demo' '02'

$lot += Req 'A. Preparation' '03 - Identifiant de lInstitut DEMO-LOCAL' GET '/api/v1/instituts?q=DEMO-LOCAL' `
    -Avant @( "pm.environment.set('suffixe', String(Date.now()).slice(-8));" ) `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('institutDemoId', String(j.donnees[0].id)); }" )

# ---------- B. SOLDES ET OUVERTURES (DG) ----------
$lot += Req 'B. Soldes et ouvertures' '04 - Les soldes : poches, totaux par devise, solde = entrees - sorties' GET '/api/v1/caisse/soldes' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Poches et totaux' "pm.expect(j.poches).to.be.an('array'); pm.expect(j.totaux).to.be.an('array');"),
        (T-Verif 'Pour chaque poche : solde = entrees - sorties' "pm.expect(j.poches.every(function (p) { return Math.abs(Number(p.solde) - (Number(p.entrees) - Number(p.sorties))) < 0.005; })).to.eql(true);"),
        (T-Verif 'Les especes en USD existent (paiements et depenses des tests precedents)' "pm.expect(j.poches.filter(function (p) { return p.devise === 'USD' && p.mode === 'ESPECES'; }).length).to.be.at.least(1);")
    )

$lot += Req 'B. Soldes et ouvertures' '05 - Solde douverture des especes USD (une seule fois dans la vie de la caisse)' POST '/api/v1/caisse/ouvertures' `
    -Entetes $hDemo -Corps @{ mode = 'ESPECES'; devise = 'USD'; montant = 500 } `
    -Tests @(
        $ok201ou409,
        (T-Verif 'Si cree : entree OUVERTURE de 500.00 USD' "if (pm.response.code === 201) { pm.expect(j.type).to.eql('OUVERTURE'); pm.expect(j.sens).to.eql('ENTREE'); pm.expect(j.montant).to.eql('500.00'); }")
    )

$lot += Req 'B. Soldes et ouvertures' '06 - Une seconde ouverture de la meme caisse = 409' POST '/api/v1/caisse/ouvertures' `
    -Entetes $hDemo -Corps @{ mode = 'ESPECES'; devise = 'USD'; montant = 700 } `
    -Tests @( (T-Statut 409), (T-Verif 'Message : ajustement' "pm.expect(j.message).to.include('ajustement');") )

$lot += Req 'B. Soldes et ouvertures' '07 - Banque sans compte = 400' POST '/api/v1/caisse/ouvertures' `
    -Entetes $hDemo -Corps @{ mode = 'BANQUE'; devise = 'USD'; montant = 10 } -Tests @( (T-Statut 400) )

$lot += Req 'B. Soldes et ouvertures' '08 - Especes avec un compte bancaire = 400' POST '/api/v1/caisse/ouvertures' `
    -Entetes $hDemo -Corps @{ mode = 'ESPECES'; devise = 'USD'; montant = 10; compteBancaireId = '00000000-0000-4000-8000-000000000000' } -Tests @( (T-Statut 400) )

$lot += Req 'B. Soldes et ouvertures' '09 - Montant negatif = 400' POST '/api/v1/caisse/ouvertures' `
    -Entetes $hDemo -Corps @{ mode = 'MOBILE_MONEY'; devise = 'FC'; montant = -5 } -Tests @( (T-Statut 400) )

$lot += Req 'B. Soldes et ouvertures' '10 - Montant nul = 400' POST '/api/v1/caisse/ouvertures' `
    -Entetes $hDemo -Corps @{ mode = 'MOBILE_MONEY'; devise = 'FC'; montant = 0 } -Tests @( (T-Statut 400) )

$lot += Req 'B. Soldes et ouvertures' '11 - Un nouveau compte bancaire en USD (cree a chaque execution)' POST '/api/v1/comptes-bancaires' `
    -Avant @( "pm.environment.set('numCompteCaisse', '66' + String(Date.now()).slice(-10));" ) `
    -Entetes $hDemo -Corps @{ banque = 'Rawbank'; intitule = 'ESSAP Compte Caisse Test'; numeroCompte = '{{numCompteCaisse}}'; devise = 'USD' } `
    -Tests @( (T-Statut 201), (T-Garder 'compteTestId' 'j.id') )

$lot += Req 'B. Soldes et ouvertures' '12 - Ouverture de ce compte : 250 USD' POST '/api/v1/caisse/ouvertures' `
    -Entetes $hDemo -Corps @{ mode = 'BANQUE'; devise = 'USD'; montant = 250; compteBancaireId = '{{compteTestId}}' } `
    -Tests @( (T-Statut 201), (T-Verif 'Entree OUVERTURE' "pm.expect(j.type).to.eql('OUVERTURE'); pm.expect(j.montant).to.eql('250.00'); pm.expect(j.compteBancaireId).to.eql(pm.environment.get('compteTestId'));") )

$lot += Req 'B. Soldes et ouvertures' '13 - Ouvrir ce compte une seconde fois = 409' POST '/api/v1/caisse/ouvertures' `
    -Entetes $hDemo -Corps @{ mode = 'BANQUE'; devise = 'USD'; montant = 250; compteBancaireId = '{{compteTestId}}' } -Tests @( (T-Statut 409) )

$lot += Req 'B. Soldes et ouvertures' '14 - La liste des ouvertures contient ce compte' GET '/api/v1/caisse/ouvertures' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Le compte test, avec numero masque' "var o = j.filter(function (x) { return x.compte && x.compte.id === pm.environment.get('compteTestId'); })[0]; pm.expect(o.montant).to.eql('250.00'); pm.expect(o.compte.numero).to.match(/^[*]{4}/);")
    )

$lot += Req 'B. Soldes et ouvertures' '15 - Son solde : 250.00 USD' GET '/api/v1/caisse/soldes' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Poche bancaire du compte test : solde 250.00, non negatif' "var p = j.poches.filter(function (x) { return x.compte && x.compte.id === pm.environment.get('compteTestId'); })[0]; pm.expect(p.mode).to.eql('BANQUE'); pm.expect(p.solde).to.eql('250.00'); pm.expect(p.negatif).to.eql(false);")
    )

# ---------- C. QUI VOIT QUOI ----------
$lot += Req 'C. Roles' '16 - Le Budget ne voit PAS les soldes = 403' GET '/api/v1/caisse/soldes' -Avant (Restaurer 'budget') -Tests @( (T-Statut 403) )
$lot += Req 'C. Roles' '17 - Le Budget ne saisit PAS douverture = 403' POST '/api/v1/caisse/ouvertures' -Corps @{ mode = 'ESPECES'; devise = 'FC'; montant = 10 } -Tests @( (T-Statut 403) )

$lot += Connexion 'C. Roles' 'sgac' 'sgac.demo' '18'
$lot += Req 'C. Roles' '19 - Le SGAC LIT les soldes' GET '/api/v1/caisse/soldes' -Tests @( (T-Statut 200), (T-Verif 'Totaux par devise' "pm.expect(j.totaux.length).to.be.at.least(1);") )
$lot += Req 'C. Roles' '20 - Le SGAC ne saisit PAS douverture = 403' POST '/api/v1/caisse/ouvertures' -Corps @{ mode = 'ESPECES'; devise = 'FC'; montant = 10 } -Tests @( (T-Statut 403) )

# ---------- D. AJUSTEMENTS (SUPER ADMIN) ----------
$lot += Connexion 'D. Ajustements' 'sa' 'superadmin' '21'

$lot += Req 'D. Ajustements' '22 - Le Super Admin retire 50 USD du compte test' POST '/api/v1/caisse/ajustements' `
    -Entetes $hDemo -Corps @{ mode = 'BANQUE'; devise = 'USD'; compteBancaireId = '{{compteTestId}}'; sens = 'SORTIE'; montant = 50; motif = 'Frais bancaires non enregistres' } `
    -Tests @( (T-Statut 201), (T-Verif 'Ajustement en sortie' "pm.expect(j.type).to.eql('AJUSTEMENT'); pm.expect(j.sens).to.eql('SORTIE'); pm.expect(j.montant).to.eql('50.00');") )

$lot += Req 'D. Ajustements' '23 - Le solde du compte test : 200.00 USD' GET '/api/v1/caisse/soldes' `
    -Avant (Restaurer 'dg') -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif '250 - 50 = 200.00' "var p = j.poches.filter(function (x) { return x.compte && x.compte.id === pm.environment.get('compteTestId'); })[0]; pm.expect(p.entrees).to.eql('250.00'); pm.expect(p.sorties).to.eql('50.00'); pm.expect(p.solde).to.eql('200.00');") )

$lot += Req 'D. Ajustements' '24 - Motif trop court = 400' POST '/api/v1/caisse/ajustements' `
    -Avant (Restaurer 'sa') -Entetes $hDemo -Corps @{ mode = 'ESPECES'; devise = 'USD'; sens = 'ENTREE'; montant = 5; motif = 'erreur' } -Tests @( (T-Statut 400) )

$lot += Req 'D. Ajustements' '25 - Sens inconnu = 400' POST '/api/v1/caisse/ajustements' `
    -Entetes $hDemo -Corps @{ mode = 'ESPECES'; devise = 'USD'; sens = 'AUTRE'; montant = 5; motif = 'Motif suffisamment long' } -Tests @( (T-Statut 400) )

$lot += Req 'D. Ajustements' '26 - Le DG ne peut PAS ajuster = 403' POST '/api/v1/caisse/ajustements' `
    -Avant (Restaurer 'dg') -Entetes $hDemo -Corps @{ mode = 'ESPECES'; devise = 'USD'; sens = 'ENTREE'; montant = 5; motif = 'Tentative du DG sur la caisse' } -Tests @( (T-Statut 403) )

# ---------- E. CLOTURE (BUDGET, COMPTAGE A LAVEUGLE) ----------
$lot += Req 'E. Cloture quotidienne' '27 - Une seule devise comptee = 400' POST '/api/v1/caisse/clotures' `
    -Avant (Restaurer 'budget') -Corps @{ lignes = @( @{ devise = 'USD'; montantCompte = 100 } ) } -Tests @( (T-Statut 400) )

$lot += Req 'E. Cloture quotidienne' '28 - La meme devise deux fois = 400' POST '/api/v1/caisse/clotures' `
    -Corps @{ lignes = @( @{ devise = 'USD'; montantCompte = 100 }, @{ devise = 'USD'; montantCompte = 50 } ) } -Tests @( (T-Statut 400) )

$lot += Req 'E. Cloture quotidienne' '29 - Montant compte negatif = 400' POST '/api/v1/caisse/clotures' `
    -Corps @{ lignes = @( @{ devise = 'USD'; montantCompte = -1 }, @{ devise = 'FC'; montantCompte = 0 } ) } -Tests @( (T-Statut 400) )

$lot += Req 'E. Cloture quotidienne' '30 - Une journee a venir = 400' POST '/api/v1/caisse/clotures' `
    -Corps @{ jour = '2099-01-01'; lignes = $ligne2 } -Tests @( (T-Statut 400) )

$lot += Req 'E. Cloture quotidienne' '31 - Date invalide = 400' POST '/api/v1/caisse/clotures' `
    -Corps @{ jour = 'hier'; lignes = $ligne2 } -Tests @( (T-Statut 400) )

$lot += Req 'E. Cloture quotidienne' '32 - Cloturer aujourdhui (201 la premiere fois du jour, sinon 409)' POST '/api/v1/caisse/clotures' `
    -Corps @{ lignes = $ligne2; note = 'Cloture de test Postman' } `
    -Tests @(
        $ok201ou409,
        (T-Verif 'Si creee : 2 lignes comptees, ni attendu ni ecart exposes au Budget' "if (pm.response.code === 201) { pm.expect(j.lignes.length).to.eql(2); pm.expect(j.lignes.every(function (l) { return l.attendu === undefined && l.ecart === undefined; })).to.eql(true); pm.expect(j.avecEcart).to.eql(undefined); }"),
        "if (pm.response.code === 201) { pm.environment.set('clotureId', j.id); }"
    )

$lot += Req 'E. Cloture quotidienne' '33 - Cloturer une seconde fois la meme journee = 409' POST '/api/v1/caisse/clotures' `
    -Corps @{ lignes = $ligne2 } -Tests @( (T-Statut 409), (T-Verif 'Message : deja cloturee' "pm.expect(j.message).to.include('clôturée');") )

$lot += Req 'E. Cloture quotidienne' '34 - Mes clotures : sans attendu ni ecart' GET '/api/v1/caisse/mes-clotures' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Au moins une, sans ecart' "pm.expect(j.clotures.length).to.be.at.least(1); pm.expect(JSON.stringify(j)).to.not.include('ecart'); pm.expect(JSON.stringify(j)).to.not.include('attendu');")
    )

$lot += Req 'E. Cloture quotidienne' '35 - Le Budget ne liste PAS toutes les clotures = 403' GET '/api/v1/caisse/clotures' -Tests @( (T-Statut 403) )

# ---------- F. LE DG ET LE SGAC VOIENT LES ECARTS ----------
$lot += Req 'F. Ecarts' '36 - Le DG liste les clotures avec attendu, compte et ecart' GET '/api/v1/caisse/clotures' `
    -Avant (Restaurer 'dg') -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Au moins une cloture' "pm.expect(j.pagination.total).to.be.at.least(1);"),
        (T-Verif 'Ecart = compte - attendu pour chaque ligne' "pm.expect(j.donnees.every(function (c) { return c.lignes.every(function (l) { return Math.abs(Number(l.compte) - Number(l.attendu) - Number(l.ecart)) < 0.005; }); })).to.eql(true);"),
        "if (j && j.donnees.length > 0) { pm.environment.set('clotureIdLue', j.donnees[0].id); }"
    )

$lot += Req 'F. Ecarts' '37 - Detail dune cloture' GET '/api/v1/caisse/clotures/{{clotureIdLue}}' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'USD et FC, avec attendu et ecart, et un indicateur' "pm.expect(j.lignes.length).to.eql(2); pm.expect(j.lignes[0]).to.have.property('attendu'); pm.expect(j.lignes[0]).to.have.property('ecart'); pm.expect(j.avecEcart).to.be.a('boolean');")
    )

$lot += Req 'F. Ecarts' '38 - Filtre : seulement les clotures avec un ecart' GET '/api/v1/caisse/clotures?avecEcart=true' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Toutes ont un ecart' "pm.expect(j.donnees.every(function (c) { return c.avecEcart === true; })).to.eql(true);") )

$lot += Req 'F. Ecarts' '39 - Cloture inconnue = 404' GET '/api/v1/caisse/clotures/00000000-0000-4000-8000-000000000000' `
    -Entetes $hDemo -Tests @( (T-Statut 404) )

$lot += Req 'F. Ecarts' '40 - Le SGAC voit les clotures' GET '/api/v1/caisse/clotures' `
    -Avant (Restaurer 'sgac') -Tests @( (T-Statut 200), (T-Verif 'Avec ecart visible' "pm.expect(j.donnees[0].lignes[0]).to.have.property('ecart');") )

$lot += Req 'F. Ecarts' '41 - Le SGAC ne cloture PAS = 403' POST '/api/v1/caisse/clotures' -Corps @{ lignes = $ligne2 } -Tests @( (T-Statut 403) )

# ---------- G. ISOLATION ----------
$lot += Connexion 'G. Isolation' 'demobBudget' 'budget.demob' '42'

$lot += Req 'G. Isolation' '43 - Ses clotures ne contiennent rien de DEMO-LOCAL' GET '/api/v1/caisse/mes-clotures' `
    -Tests @( (T-Statut 200), (T-Verif 'Aucune cloture de DEMO-LOCAL' "pm.expect(j.clotures.filter(function (c) { return c.id === pm.environment.get('clotureIdLue'); }).length).to.eql(0);") )

$lot += Connexion 'G. Isolation' 'demobSgac' 'sgac.demob' '44'

$lot += Req 'G. Isolation' '45 - Une cloture dun autre institut = 404' GET '/api/v1/caisse/clotures/{{clotureIdLue}}' -Tests @( (T-Statut 404) )

$lot += Req 'G. Isolation' '46 - Ses soldes ne contiennent pas le compte de DEMO-LOCAL' GET '/api/v1/caisse/soldes' `
    -Tests @( (T-Statut 200), (T-Verif 'Aucune poche de ce compte' "pm.expect(j.poches.filter(function (p) { return p.compte && p.compte.id === pm.environment.get('compteTestId'); }).length).to.eql(0);") )

$lot += Req 'G. Isolation' '47 - SANS jeton = 401' GET '/api/v1/caisse/soldes' -SansAuth -Tests @( (T-Statut 401) )

Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B6e-2 (caisse centrale : soldes, ouvertures, ajustements, clotures)' -Requetes $lot -Sortie 'postman/B6e2-Caisse.postman_collection.json'