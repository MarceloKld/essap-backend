. "$PSScriptRoot\generer.ps1"
$mdp = 'Essap@Dev2026'
$hDemo = @{ 'X-Institut-Id' = '{{institutDemoId}}' }
$lot = @()

function Restaurer($role) {
    @( "pm.environment.set('accessToken', pm.environment.get('${role}Token'));", "pm.environment.set('accessExpireAt', pm.environment.get('${role}Expire'));" )
}
# La connexion est rangée dans le dossier de la section qu'elle sert : l'ordre d'exécution reste celui du script.
function Connexion($dossier, $role, $identifiant, $numero) {
    Req $dossier ("{0} - Connexion {1}" -f $numero, $identifiant) POST '/api/v1/auth/connexion' -SansAuth `
        -Corps @{ identifiant = $identifiant; motDePasse = $mdp } `
        -Tests @(
            (T-Statut 200),
            "if (j) { pm.environment.set('${role}Token', j.jetonAcces); pm.environment.set('${role}Expire', String(Date.now() + j.expireDansSecondes * 1000)); }"
        )
}

# ---------- A. TAUX DE CHANGE ----------
$lot += Connexion 'A. Taux de change' 'budget' 'budget.demo' '01'

$lot += Req 'A. Taux de change' '02 - Le taux en vigueur' GET '/api/v1/taux-change/courant' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'USD vers FC, 6 decimales' "pm.expect(j.deviseSource).to.eql('USD'); pm.expect(j.deviseCible).to.eql('FC'); pm.expect(j.taux).to.match(/^[0-9]+[.][0-9]{6}/);")
    )

$lot += Req 'A. Taux de change' '03 - Fixer un taux de 2900' POST '/api/v1/taux-change' `
    -Corps @{ taux = 2900 } `
    -Tests @( (T-Statut 201), (T-Verif 'Taux 2900.000000' "pm.expect(j.taux).to.eql('2900.000000');") )

$lot += Req 'A. Taux de change' '04 - 5000 sans confirmation (ecart > 50 pour cent) = 409' POST '/api/v1/taux-change' `
    -Corps @{ taux = 5000 } `
    -Tests @( (T-Statut 409), (T-Verif 'Message : confirmer' "pm.expect(j.message).to.include('confirmer');") )

$lot += Req 'A. Taux de change' '05 - 5000 avec confirmation = 201' POST '/api/v1/taux-change' `
    -Corps @{ taux = 5000; confirmer = $true } `
    -Tests @( (T-Statut 201), (T-Verif 'Taux 5000.000000' "pm.expect(j.taux).to.eql('5000.000000');") )

$lot += Req 'A. Taux de change' '06 - Retour a 2900 (avec confirmation)' POST '/api/v1/taux-change' `
    -Corps @{ taux = 2900; confirmer = $true } `
    -Tests @( (T-Statut 201), (T-Verif 'Taux 2900.000000' "pm.expect(j.taux).to.eql('2900.000000');") )

$lot += Req 'A. Taux de change' '07 - Taux nul = 400' POST '/api/v1/taux-change' -Corps @{ taux = 0 } -Tests @( (T-Statut 400) )
$lot += Req 'A. Taux de change' '08 - Sept decimales = 400' POST '/api/v1/taux-change' -Corps @{ taux = 2900.1234567 } -Tests @( (T-Statut 400) )
$lot += Req 'A. Taux de change' '09 - Taux trop eleve = 400' POST '/api/v1/taux-change' -Corps @{ taux = 5000000 } -Tests @( (T-Statut 400) )

$lot += Req 'A. Taux de change' '10 - Date de debut dans le passe = 409' POST '/api/v1/taux-change' `
    -Corps @{ taux = 2900; valideDepuis = '2020-01-01T00:00:00Z' } `
    -Tests @( (T-Statut 409), (T-Verif 'Message : posterieur' "pm.expect(j.message).to.include('post');") )

$lot += Req 'A. Taux de change' '11 - Date de debut a plus de 7 jours dans le futur = 400' POST '/api/v1/taux-change' `
    -Corps @{ taux = 2900; valideDepuis = '2099-01-01T00:00:00Z' } -Tests @( (T-Statut 400) )

$lot += Req 'A. Taux de change' '12 - Historique : le plus recent dabord' GET '/api/v1/taux-change?limite=10' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Le plus recent est 2900' "pm.expect(j.donnees[0].taux).to.eql('2900.000000'); pm.expect(j.pagination.total).to.be.above(3);"),
        (T-Verif 'Ordre decroissant' "var d = j.donnees.map(function (t) { return t.valideDepuis; }); pm.expect(d).to.eql(d.slice().sort().reverse());")
    )

$lot += Req 'A. Taux de change' '13 - Convertir 100 USD en FC' GET '/api/v1/taux-change/convertir?montant=100&de=USD&vers=FC' `
    -Tests @( (T-Statut 200), (T-Verif '290000.00 FC' "pm.expect(j.resultat).to.eql('290000.00'); pm.expect(j.taux).to.eql('2900.000000');") )

$lot += Req 'A. Taux de change' '14 - Convertir 145000 FC en USD' GET '/api/v1/taux-change/convertir?montant=145000&de=FC&vers=USD' `
    -Tests @( (T-Statut 200), (T-Verif '50.00 USD' "pm.expect(j.resultat).to.eql('50.00');") )

$lot += Req 'A. Taux de change' '15 - Convertir 1000 FC en USD : arrondi au centime' GET '/api/v1/taux-change/convertir?montant=1000&de=FC&vers=USD' `
    -Tests @( (T-Statut 200), (T-Verif '0.34 USD' "pm.expect(j.resultat).to.eql('0.34');") )

$lot += Req 'A. Taux de change' '16 - Meme devise : montant inchange, aucun taux' GET '/api/v1/taux-change/convertir?montant=42.5&de=USD&vers=USD' `
    -Tests @( (T-Statut 200), (T-Verif 'Inchange' "pm.expect(j.resultat).to.eql('42.50'); pm.expect(j.taux).to.eql(null);") )

$lot += Req 'A. Taux de change' '17 - Au taux dune date passee (15 septembre : 2800)' GET '/api/v1/taux-change/convertir?montant=100&de=USD&vers=FC&le=2026-09-15' `
    -Tests @( (T-Statut 200), (T-Verif 'Taux de lepoque' "pm.expect(j.resultat).to.eql('280000.00'); pm.expect(j.taux).to.eql('2800.000000');") )

$lot += Req 'A. Taux de change' '18 - Avant le premier taux = 404' GET '/api/v1/taux-change/convertir?montant=100&de=USD&vers=FC&le=2020-01-01' `
    -Tests @( (T-Statut 404) )

$lot += Req 'A. Taux de change' '19 - Devise inconnue = 400' GET '/api/v1/taux-change/convertir?montant=100&de=EUR&vers=FC' -Tests @( (T-Statut 400) )
$lot += Req 'A. Taux de change' '20 - Montant negatif = 400' GET '/api/v1/taux-change/convertir?montant=-5&de=USD&vers=FC' -Tests @( (T-Statut 400) )

$lot += Connexion 'A. Taux de change' 'sgac' 'sgac.demo' '21'
$lot += Req 'A. Taux de change' '22 - Le SGAC LIT le taux' GET '/api/v1/taux-change/courant' `
    -Tests @( (T-Statut 200), (T-Verif 'Taux 2900.000000' "pm.expect(j.taux).to.eql('2900.000000');") )
$lot += Req 'A. Taux de change' '23 - Le SGAC ne peut PAS fixer un taux = 403' POST '/api/v1/taux-change' `
    -Corps @{ taux = 2900 } -Tests @( (T-Statut 403) )

$lot += Connexion 'A. Taux de change' 'dg' 'dg.demo' '24'
$lot += Req 'A. Taux de change' '25 - Identifiant de lInstitut DEMO-LOCAL' GET '/api/v1/instituts?q=DEMO-LOCAL' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('institutDemoId', String(j.donnees[0].id)); }" )
$lot += Req 'A. Taux de change' '26 - Le DG fixe un taux (en choisissant linstitut)' POST '/api/v1/taux-change' `
    -Entetes $hDemo -Corps @{ taux = 2900 } `
    -Tests @( (T-Statut 201), (T-Verif 'Taux 2900.000000' "pm.expect(j.taux).to.eql('2900.000000');") )

# ---------- B. COMPTES BANCAIRES (le DG est connecte) ----------
$corpsUsd = @{ banque = 'Rawbank'; intitule = 'ESSAP Compte Test'; numeroCompte = '{{numCompte}}'; devise = 'USD'; agence = 'Gombe'; swift = 'rawbcdkx'; visibleEtudiants = $true }

$lot += Req 'B. Comptes bancaires' '27 - Ajouter un compte en dollars (SWIFT mis en majuscules)' POST '/api/v1/comptes-bancaires' `
    -Entetes $hDemo `
    -Avant @( "pm.environment.set('numCompte', '77' + String(Date.now()).slice(-10));" ) `
    -Corps $corpsUsd `
    -Tests @(
        (T-Statut 201),
        (T-Verif 'USD, actif, visible, SWIFT en majuscules' "pm.expect(j.devise).to.eql('USD'); pm.expect(j.actif).to.eql(true); pm.expect(j.visibleEtudiants).to.eql(true); pm.expect(j.swift).to.eql('RAWBCDKX');"),
        (T-Garder 'compteId' 'j.id')
    )

$lot += Req 'B. Comptes bancaires' '28 - Meme compte = 409' POST '/api/v1/comptes-bancaires' `
    -Entetes $hDemo -Corps $corpsUsd -Tests @( (T-Statut 409) )

$lot += Req 'B. Comptes bancaires' '29 - Un compte en francs sans les champs facultatifs' POST '/api/v1/comptes-bancaires' `
    -Entetes $hDemo `
    -Avant @( "pm.environment.set('numCompte2', '88' + String(Date.now()).slice(-10));" ) `
    -Corps @{ banque = 'Equity BCDC'; intitule = 'ESSAP Compte FC Test'; numeroCompte = '{{numCompte2}}'; devise = 'FC' } `
    -Tests @(
        (T-Statut 201),
        (T-Verif 'FC, SWIFT et agence vides, non visible' "pm.expect(j.devise).to.eql('FC'); pm.expect(j.swift).to.eql(null); pm.expect(j.agence).to.eql(null); pm.expect(j.visibleEtudiants).to.eql(false);"),
        (T-Garder 'compteId2' 'j.id')
    )

$lot += Req 'B. Comptes bancaires' '30 - Devise EUR = 400' POST '/api/v1/comptes-bancaires' `
    -Entetes $hDemo -Corps @{ banque = 'Test'; intitule = 'Test'; numeroCompte = '123456789'; devise = 'EUR' } -Tests @( (T-Statut 400) )
$lot += Req 'B. Comptes bancaires' '31 - Numero trop court = 400' POST '/api/v1/comptes-bancaires' `
    -Entetes $hDemo -Corps @{ banque = 'Test'; intitule = 'Test'; numeroCompte = 'ab'; devise = 'USD' } -Tests @( (T-Statut 400) )
$lot += Req 'B. Comptes bancaires' '32 - SWIFT invalide = 400' POST '/api/v1/comptes-bancaires' `
    -Entetes $hDemo -Corps @{ banque = 'Test'; intitule = 'Test'; numeroCompte = '123456789'; devise = 'USD'; swift = 'XX' } -Tests @( (T-Statut 400) )

$lot += Req 'B. Comptes bancaires' '33 - Lister : les comptes de test et ceux du seed' GET '/api/v1/comptes-bancaires?limite=100' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Mes deux comptes sont la' "var ids = j.donnees.map(function (c) { return c.id; }); pm.expect(ids).to.include(pm.environment.get('compteId')); pm.expect(ids).to.include(pm.environment.get('compteId2'));"),
        (T-Verif 'Les deux devises existent' "var d = j.donnees.map(function (c) { return c.devise; }); pm.expect(d).to.include('USD'); pm.expect(d).to.include('FC');")
    )

$lot += Req 'B. Comptes bancaires' '34 - Filtre sur les comptes en francs' GET '/api/v1/comptes-bancaires?devise=FC&limite=100' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Uniquement des FC' "pm.expect(j.donnees.every(function (c) { return c.devise === 'FC'; })).to.eql(true);") )

$lot += Req 'B. Comptes bancaires' '35 - Detail dun compte' GET '/api/v1/comptes-bancaires/{{compteId}}' `
    -Entetes $hDemo `
    -Tests @( (T-Statut 200), (T-Verif 'Numero complet' "pm.expect(j.numeroCompte).to.eql(pm.environment.get('numCompte'));") )

$lot += Req 'B. Comptes bancaires' '36 - Modifier lintitule et la visibilite' PATCH '/api/v1/comptes-bancaires/{{compteId}}' `
    -Entetes $hDemo -Corps @{ intitule = 'ESSAP Compte Test modifie'; visibleEtudiants = $false } `
    -Tests @( (T-Statut 200), (T-Verif 'Modifie' "pm.expect(j.intitule).to.eql('ESSAP Compte Test modifie'); pm.expect(j.visibleEtudiants).to.eql(false);") )

$lot += Req 'B. Comptes bancaires' '37 - Changer le NUMERO est interdit = 400' PATCH '/api/v1/comptes-bancaires/{{compteId}}' `
    -Entetes $hDemo -Corps @{ numeroCompte = '000000000' } -Tests @( (T-Statut 400) )

$lot += Req 'B. Comptes bancaires' '38 - Changer la DEVISE est interdit = 400' PATCH '/api/v1/comptes-bancaires/{{compteId}}' `
    -Entetes $hDemo -Corps @{ devise = 'FC' } -Tests @( (T-Statut 400) )

$lot += Req 'B. Comptes bancaires' '39 - Desactiver un compte' PATCH '/api/v1/comptes-bancaires/{{compteId2}}' `
    -Entetes $hDemo -Corps @{ actif = $false } `
    -Tests @( (T-Statut 200), (T-Verif 'Inactif' "pm.expect(j.actif).to.eql(false);") )

$lot += Req 'B. Comptes bancaires' '40 - La liste des comptes ACTIFS ne le contient plus' GET '/api/v1/comptes-bancaires?actif=true&limite=100' `
    -Entetes $hDemo `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Compte desactive absent, compte actif present' "var ids = j.donnees.map(function (c) { return c.id; }); pm.expect(ids).to.not.include(pm.environment.get('compteId2')); pm.expect(ids).to.include(pm.environment.get('compteId'));")
    )

$lot += Req 'B. Comptes bancaires' '41 - Un compte desactive reste consultable' GET '/api/v1/comptes-bancaires/{{compteId2}}' `
    -Entetes $hDemo -Tests @( (T-Statut 200), (T-Verif 'Toujours la' "pm.expect(j.actif).to.eql(false);") )

# ---------- C. ROLES ET ISOLATION ----------
$lot += Req 'C. Roles et isolation' '42 - Le Budget LIT les comptes' GET '/api/v1/comptes-bancaires?limite=5' `
    -Avant (Restaurer 'budget') -Tests @( (T-Statut 200) )
$lot += Req 'C. Roles et isolation' '43 - Le Budget ne peut PAS ajouter un compte = 403' POST '/api/v1/comptes-bancaires' `
    -Corps $corpsUsd -Tests @( (T-Statut 403) )
$lot += Req 'C. Roles et isolation' '44 - Le Budget ne peut PAS modifier un compte = 403' PATCH '/api/v1/comptes-bancaires/{{compteId}}' `
    -Corps @{ actif = $false } -Tests @( (T-Statut 403) )

$lot += Req 'C. Roles et isolation' '45 - Le SGAC LIT les comptes' GET '/api/v1/comptes-bancaires?limite=5' `
    -Avant (Restaurer 'sgac') -Tests @( (T-Statut 200) )
$lot += Req 'C. Roles et isolation' '46 - Le SGAC ne peut PAS ajouter un compte = 403' POST '/api/v1/comptes-bancaires' `
    -Corps $corpsUsd -Tests @( (T-Statut 403) )

$lot += Connexion 'C. Roles et isolation' 'demob' 'sgac.demob' '47'
$lot += Req 'C. Roles et isolation' '48 - Un autre institut ne voit PAS le compte = 404' GET '/api/v1/comptes-bancaires/{{compteId}}' `
    -Tests @( (T-Statut 404) )
$lot += Req 'C. Roles et isolation' '49 - Sa liste ne contient pas mes comptes' GET '/api/v1/comptes-bancaires?limite=100' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Aucun compte de DEMO-LOCAL' "var ids = j.donnees.map(function (c) { return c.id; }); pm.expect(ids).to.not.include(pm.environment.get('compteId'));")
    )
$lot += Req 'C. Roles et isolation' '50 - Ses taux sont independants (2850 du seed)' GET '/api/v1/taux-change/courant' `
    -Tests @( (T-Statut 200), (T-Verif 'Taux propre a DEMO-B' "pm.expect(j.taux).to.eql('2850.000000');") )
$lot += Req 'C. Roles et isolation' '51 - Il ne peut PAS fixer un taux = 403' POST '/api/v1/taux-change' `
    -Corps @{ taux = 2900 } -Tests @( (T-Statut 403) )
$lot += Req 'C. Roles et isolation' '52 - SANS jeton = 401' GET '/api/v1/taux-change/courant' -SansAuth -Tests @( (T-Statut 401) )

Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B6b (taux de change et comptes bancaires)' -Requetes $lot -Sortie 'postman/B6b-Taux-Comptes.postman_collection.json'