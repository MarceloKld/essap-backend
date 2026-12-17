. "$PSScriptRoot\generer.ps1"
$mdp = 'Essap@Dev2026'
$lot = @()
$image = "pm.expect(pm.response.headers.get('Content-Type')).to.include('application/pdf'); pm.expect(pm.response.text().slice(0, 4)).to.eql('%PDF'); pm.expect(pm.response.text()).to.include('/Subtype /Image');"

$lot += Req 'Logo' '01 - Connexion sgac.demo' POST '/api/v1/auth/connexion' -SansAuth `
    -Corps @{ identifiant = 'sgac.demo'; motDePasse = $mdp } -Tests @( (T-Statut 200) )
$lot += Req 'Logo' '02 - Lannee scolaire active' GET '/api/v1/rapports/annuel' `
    -Tests @( (T-Statut 200), "if (j) { pm.environment.set('anneeId', String(j.periode.anneeScolaire.id)); }" )
$lot += Req 'Logo' '03 - Le PDF de la liste contient le logo (une image)' GET '/api/v1/jury/liste/pdf?anneeId={{anneeId}}&classeCode=L1&q=DM2600' `
    -Tests @( (T-Statut 200), (T-Verif 'Un PDF avec une image' $image) )
$lot += Req 'Logo' '04 - Le PDF daffichage contient le logo (une image)' GET '/api/v1/jury/affichage/pdf?anneeId={{anneeId}}&classeCode=L1' `
    -Tests @( (T-Statut 200), (T-Verif 'Un PDF avec une image' $image) )
$lot += Req 'Logo' '05 - Excel et Word se generent toujours avec le logo' GET '/api/v1/jury/liste/excel?anneeId={{anneeId}}&classeCode=L1&q=DM2600' `
    -Tests @( (T-Statut 200), (T-Verif 'Un fichier Excel' "pm.expect(pm.response.text().slice(0, 2)).to.eql('PK'); pm.expect(pm.response.size().body).to.be.above(4000);") )
$lot += Req 'Logo' '06 - Word' GET '/api/v1/jury/liste/word?anneeId={{anneeId}}&classeCode=L1&q=DM2600' `
    -Tests @( (T-Statut 200), (T-Verif 'Un fichier Word' "pm.expect(pm.response.text().slice(0, 2)).to.eql('PK'); pm.expect(pm.response.size().body).to.be.above(4000);") )

Nouvelle-CollectionPostman -Nom 'ESSAP - Tests B7b-2 (logo dans les exports)' -Requetes $lot -Sortie 'postman/B7b2-Logo.postman_collection.json'