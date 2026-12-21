. "$PSScriptRoot\generer.ps1"
$mdp = 'Essap@Dev2026'
$hDemo = @{ 'X-Institut-Id' = '{{institutDemoId}}' }
$lot = @()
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
$trouverLocal = "var l = j.chaines.filter(function (c) { return c.institut && c.institut.code === 'DEMO-LOCAL'; })[0];"

# ---------- A. PREPARATION ----------
$lot += Connexion 'A. Preparation' 'sa' 'superadmin'
$lot += Connexion 'A. Preparation' 'dg' 'dg.demo'
$lot += Connexion 'A. Preparation' 'sgac' 'sgac.demo'
$lot += Connexion 'A. Preparation' 'budget' 'budget.demo'
$lot += Req 'A. Preparation' (Titre 'Identifiant de lInstitut DEMO-LOCAL') GET '/api/v1/instituts?q=DEMO-LOCAL' `
    -Avant (Restaurer 'sa') -Tests @( (T-Statut 200), "if (j) { pm.environment.set('institutDemoId', String(j.donnees[0].id)); }" )

# ---------- B. LA VERIFICATION ----------
$lot += Req 'B. Verification' (Titre 'Verifier TOUTES les chaines du journal') GET '/api/v1/audit-integrite' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Toutes les chaines sont intactes' "pm.expect(j.toutesValides).to.eql(true); pm.expect(j.verifieLe).to.be.a('string'); pm.expect(j.chaines.length).to.be.at.least(2); pm.expect(j.chaines.every(function (c) { return c.valide === true && c.premiereAlteration === null; })).to.eql(true);"),
        (T-Verif 'Chaque chaine : rangs de 1 a n, une tete de 64 caracteres hexadecimaux' "pm.expect(j.chaines.every(function (c) { return c.lignes === 0 || (c.tete.rang === c.lignes && c.tete.empreinte.length === 64 && /^[0-9a-f]+/.test(c.tete.empreinte)); })).to.eql(true);"),
        (T-Verif 'DEMO-LOCAL a sa chaine, et la chaine globale existe' ($trouverLocal + " pm.expect(l).to.be.an('object'); pm.expect(l.portee).to.eql('INSTITUT'); pm.expect(l.lignes).to.be.at.least(50); var g = j.chaines.filter(function (c) { return c.portee === 'GLOBALE'; })[0]; pm.expect(g).to.be.an('object'); pm.expect(g.institut).to.eql(null); pm.expect(g.chaine).to.eql(0);")),
        ("if (j) { " + $trouverLocal + " pm.environment.set('auditLignes', String(l.lignes)); pm.environment.set('auditTete', l.tete.empreinte); }")
    )
$lot += Req 'B. Verification' (Titre 'Une action auditee dans DEMO-LOCAL : le DG enregistre les seuils (inchanges)') PUT '/api/v1/jury/parametres' `
    -Avant (Restaurer 'dg') -Entetes $hDemo -Corps @{ bas = 50; moyen = 80; haut = 90; ordre = 100 } -Tests @( (T-Statut 200) )
$lot += Req 'B. Verification' (Titre 'Verifier la chaine de DEMO-LOCAL seule : UNE ligne de plus, une nouvelle tete, toujours intacte') GET '/api/v1/audit-integrite?institutId={{institutDemoId}}' `
    -Avant (Restaurer 'sa') `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Une seule chaine, une ligne de plus' "pm.expect(j.chaines.length).to.eql(1); var c = j.chaines[0]; pm.expect(c.valide).to.eql(true); pm.expect(c.institut.code).to.eql('DEMO-LOCAL'); pm.expect(c.lignes).to.eql(Number(pm.environment.get('auditLignes')) + 1); pm.expect(c.tete.rang).to.eql(c.lignes);"),
        (T-Verif 'La tete a change : chaque ligne modifie lempreinte' "pm.expect(j.chaines[0].tete.empreinte).to.not.eql(pm.environment.get('auditTete'));")
    )
$lot += Req 'B. Verification' (Titre 'La chaine globale (appel A)') GET '/api/v1/audit-integrite?globale=true' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Une chaine, globale, sans institut, intacte' "pm.expect(j.chaines.length).to.eql(1); var g = j.chaines[0]; pm.expect(g.portee).to.eql('GLOBALE'); pm.expect(g.institut).to.eql(null); pm.expect(g.valide).to.eql(true); pm.expect(g.lignes).to.be.at.least(2);"),
        "if (j) { pm.environment.set('globaleLignes', String(j.chaines[0].lignes)); pm.environment.set('globaleTete', j.chaines[0].tete.empreinte); }"
    )
$lot += Req 'B. Verification' (Titre 'La chaine globale (appel B) : la verification precedente a ete TRACEE, une ligne de plus') GET '/api/v1/audit-integrite?globale=true' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Exactement une ligne de plus, nouvelle tete' "var g = j.chaines[0]; pm.expect(g.valide).to.eql(true); pm.expect(g.lignes).to.eql(Number(pm.environment.get('globaleLignes')) + 1); pm.expect(g.tete.empreinte).to.not.eql(pm.environment.get('globaleTete'));")
    )
$lot += Req 'B. Verification' (Titre 'Les deux chaines ensemble : la globale puis celle de linstitut') GET '/api/v1/audit-integrite?institutId={{institutDemoId}}&globale=true' `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Deux chaines, la globale en premier' "pm.expect(j.chaines.length).to.eql(2); pm.expect(j.chaines[0].portee).to.eql('GLOBALE'); pm.expect(j.chaines[1].portee).to.eql('INSTITUT'); pm.expect(j.toutesValides).to.eql(true);")
    )

# ---------- C. ERREURS ----------
$lot += Req 'C. Erreurs' (Titre 'Institut inconnu = 404') GET '/api/v1/audit-integrite?institutId=999999' -Tests @( (T-Statut 404) )
$lot += Req 'C. Erreurs' (Titre 'institutId = 0 = 400') GET '/api/v1/audit-integrite?institutId=0' -Tests @( (T-Statut 400) )
$lot += Req 'C. Erreurs' (Titre 'institutId = abc = 400') GET '/api/v1/audit-integrite?institutId=abc' -Tests @( (T-Statut 400) )
$lot += Req 'C. Erreurs' (Titre 'Parametre inconnu = 400') GET '/api/v1/audit-integrite?x=1' -Tests @( (T-Statut 400) )

# ---------- D. QUI PEUT VERIFIER ----------
$lot += Req 'D. Roles' (Titre 'Le DG ne verifie PAS le journal = 403') GET '/api/v1/audit-integrite' -Avant (Restaurer 'dg') -Entetes $hDemo -Tests @( (T-Statut 403) )
$lot += Req 'D. Roles' (Titre 'Le SGAC ne verifie PAS le journal = 403') GET '/api/v1/audit-integrite' -Avant (Restaurer 'sgac') -Tests @( (T-Statut 403) )
$lot += Req 'D. Roles' (Titre 'Le Budget ne verifie PAS le journal = 403') GET '/api/v1/audit-integrite' -Avant (Restaurer 'budget') -Tests @( (T-Statut 403) )
$lot += Req 'D. Roles' (Titre 'Sans jeton = 401') GET '/api/v1/audit-integrite' -SansAuth -Tests @( (T-Statut 401) )

Write-Host ("Requetes dans la collection : {0}" -f $lot.Count) -ForegroundColor Cyan
Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B8b (integrite du journal daudit)' -Requetes $lot -Sortie 'postman/B8b-Audit.postman_collection.json'