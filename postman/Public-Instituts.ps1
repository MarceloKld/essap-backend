. "$PSScriptRoot\generer.ps1"
$lot = @()

$lot += Req 'Public' '01 - La liste des instituts, SANS aucune connexion' GET '/api/v1/public/instituts' -SansAuth `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'DEMO-LOCAL est dans la liste, avec son nom' "var d = j.instituts.filter(function (i) { return i.code === 'DEMO-LOCAL'; })[0]; pm.expect(d).to.be.an('object'); pm.expect(d.nom).to.be.a('string'); pm.environment.set('listeNomLocal', d.nom); pm.environment.set('listeLogoLocal', String(d.logoUrl));"),
        (T-Verif 'Seulement des informations publiques : aucun identifiant interne, aucun e-mail' "pm.expect(j.instituts.length).to.be.at.least(1); pm.expect(j.instituts.every(function (i) { return Object.keys(i).sort().join() === 'adresse,code,logoUrl,nom,parDefaut,sigle,telephone,telephone2'; })).to.eql(true);"),
        (T-Verif 'Linstitut principal vient en premier, et codeParDefaut le designe' "var p = j.instituts.filter(function (i) { return i.parDefaut; }); pm.expect(p.length).to.be.at.most(1); if (p.length === 1) { pm.expect(j.instituts[0].parDefaut).to.eql(true); pm.expect(j.codeParDefaut).to.eql(p[0].code); } else { pm.expect(j.codeParDefaut).to.eql(null); }"),
        (T-Verif 'Page publique : mise en memoire autorisee' "pm.expect(pm.response.headers.get('Cache-Control')).to.include('public');")
    )

$lot += Req 'Public' '02 - La fiche de DEMO-LOCAL est coherente avec la liste (meme nom, meme logo)' GET '/api/v1/public/inscription/DEMO-LOCAL' -SansAuth `
    -Tests @(
        (T-Statut 200),
        (T-Verif 'Meme nom et meme logo que dans la liste' "pm.expect(j.institut.nom).to.eql(pm.environment.get('listeNomLocal')); pm.expect(String(j.institut.logoUrl)).to.eql(pm.environment.get('listeLogoLocal'));")
    )

$lot += Req 'Public' '03 - Un code inconnu = 404' GET '/api/v1/public/inscription/INCONNU' -SansAuth -Tests @( (T-Statut 404) )

Nouvelle-CollectionPostman -Nom 'ESSAP - Tests publics (liste des instituts)' -Requetes $lot -Sortie 'postman/Public-Instituts.postman_collection.json'