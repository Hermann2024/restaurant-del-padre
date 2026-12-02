# Osteria Del Padre — Site + commandes

Site vitrine + système de commandes (client → cuisine) avec numéro de suivi. Les commandes sont persistées en **MySQL**.

## Prérequis

- Node.js
- MySQL 8+ (local ou Docker)

### MySQL via Docker

```bash
docker compose up -d
cp .env.example .env
```

### MySQL local (Homebrew)

```bash
brew services start mysql
mysql -u root -e "CREATE DATABASE osteria_del_padre; CREATE USER 'delpadre'@'localhost' IDENTIFIED BY 'delpadre'; GRANT ALL ON osteria_del_padre.* TO 'delpadre'@'localhost'; FLUSH PRIVILEGES;"
cp .env.example .env
```

## Lancer

```bash
npm install
npm start
```

Au premier démarrage, le serveur crée la table `orders` et importe éventuellement `server/orders.json` s’il existe encore.

- Site : http://localhost:3080  
- Commander : http://localhost:3080/commander  
- Cuisine : http://localhost:3080/cuisine  
- Suivi client : http://localhost:3080/suivi  

## Variables d’environnement

Voir `.env.example` : `MYSQL_*`, `PORT`, `KITCHEN_PIN`.

## Parcours client

1. Choisir sur place / emporter / livraison  
2. Remplir le panier  
3. Donner nom + téléphone (+ adresse si livraison)  
4. Recevoir un **numéro de commande**  
5. Suivre le statut sur `/suivi`  

## Cuisine

L’écran `/cuisine` est protégé par un **code PIN** (défaut : `1984`, variable d’environnement `KITCHEN_PIN`).

Après saisie du code, les commandes s’affichent en direct (SSE) avec détail des plats, client, notes. Boutons : En préparation → Prête → Terminée.
