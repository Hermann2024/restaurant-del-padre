# Osteria Del Padre — Site + commandes

Site vitrine + système de commandes (client → cuisine) avec numéro de suivi.

## Lancer

```bash
npm install
npm start
```

- Site : http://localhost:3080  
- Commander : http://localhost:3080/commander  
- Cuisine : http://localhost:3080/cuisine  
- Suivi client : http://localhost:3080/suivi  

## Parcours client

1. Choisir sur place / emporter / livraison  
2. Remplir le panier  
3. Donner nom + téléphone (+ adresse si livraison)  
4. Recevoir un **numéro de commande**  
5. Suivre le statut sur `/suivi`  

## Cuisine

L’écran `/cuisine` est protégé par un **code PIN** (défaut : `1984`, variable d’environnement `KITCHEN_PIN`).

Après saisie du code, les commandes s’affichent en direct (SSE) avec détail des plats, client, notes. Boutons : En préparation → Prête → Terminée.
