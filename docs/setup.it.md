# Analysis Harness

I contributi sono benvenuti: vedi [come contribuire](../CONTRIBUTING.md). Il codice del progetto è distribuito sotto [licenza MIT](../LICENSE); il font Nunito Sans mantiene la [SIL Open Font License 1.1](../public/nunito-sans-OFL.txt). Le dipendenze di terzi mantengono le rispettive licenze.

Workspace per analizzare uno snapshot tabellare con schema scelto dall’utente (PostgreSQL, export SQLite/CSV o formato portabile), conversare con un agente e approvare calcoli e dashboard. Il progetto parte vuoto: nessun dump, account, allegato, report, workflow, cronologia o credenziale preesistente. Non serve una connessione a un database remoto.

## Aprire il workspace

Con Python 3, Docker e Compose disponibili, dalla cartella del progetto:

```sh
./local/start.sh
# Modalità locale: apri http://127.0.0.1:3480
```

Senza `.env`, il primo avvio interattivo propone il setup; premi Invio per lavorare in locale senza abilitare alcun upload. Senza terminale usa gli stessi default. **Se `.env` esiste già**, esegui `python3 local/setup.py` e poi `./local/start.sh` per riconfigurare l’installazione senza rigenerare le password. Il setup salva le chiavi locali nel file privato `.env`, ignorato da Git. Per copiare solo la chiave da incollare nel login: `awk -F= '$1=="LOCAL_ACCESS_KEY"{printf "%s",$2}' .env | pbcopy`. La web app ascolta solo su loopback. L'account locale viene creato al primo accesso riuscito. Puoi esplorare l’interfaccia senza un modello e senza dati. Il primo avvio scarica immagini e dipendenze pubbliche.

Per fermare l'installazione base e l'eventuale endpoint: `docker compose --profile upload stop`. Per riaprirla: `./local/start.sh`. Non usare `down -v` se vuoi conservare il tuo lavoro.

### Aggiornare un workspace già inizializzato

Se il database usa ancora il nome precedente per la tabella delle migrazioni, rinomina la tabella esistente in `public.workspace_migrations` prima di riavviare; non crearne una vuota. Il registro contiene `name`, `sha256` e `applied_at`: i checksum delle migrazioni già applicate devono restare invariati. Le installazioni nuove non richiedono questo passaggio. Dopo l’aggiornamento ricarica le schede aperte per usare i nuovi header del workspace.

## Accesso con Cloudflare (facoltativo)

Configura un hostname HTTPS che inoltri alla web app su `127.0.0.1:3480` (es. Cloudflare Tunnel). Il setup non crea tunnel o DNS. In Cloudflare Zero Trust crea una [applicazione SaaS OIDC](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/saas-apps/generic-oidc-saas/), consenti solo le identità desiderate, abilita PKCE e registra `https://TUO-HOST/api/auth/callback/cloudflare`. Servono `openid email profile` e il claim booleano `email_verified=true` dall’IdP; se manca, il login viene rifiutato.

Esegui `python3 local/setup.py`, scegli `cloudflare`, inserisci origine, issuer, client ID, secret, dominio email e indirizzo del proprietario. Poi esegui `./local/start.sh`. Solo l’indirizzo verificato configurato come proprietario riceve automaticamente i privilegi amministrativi OIDC. La chiave locale non consente il login sull’origine HTTPS. Gli account OIDC sono distinti dall’account locale: non viene trasferita la proprietà delle chat. Per tornare all’accesso locale riesegui il setup scegliendo `local` e riavvia; rimuovi anche la pubblicazione sul tunnel.

## Caricare uno snapshot via API (facoltativo)

Nel setup abilita l’endpoint e poi avvia il workspace. `POST http://127.0.0.1:3481/v1/snapshots` richiede `Authorization: Bearer <SOURCE_UPLOAD_KEY>` e `Content-Type: application/json`. Il token generato in `.env` è separato dalle sessioni web. Il servizio ascolta sul loopback dell’host; per un mittente remoto configura un inoltro HTTPS separato, non pubblicare direttamente la porta. Tratta il token come un segreto amministrativo. Le tabelle importate sono la fonte **condivisa dell’installazione**, non allegati privati di un utente.

Il formato portabile v1 accetta più tabelle in **un unico snapshot immutabile** (massimo 16 MiB di JSON UTF-8). Non accetta SQL, URL di connessione o dump binari. Esempio di payload:

```json
{"version":1,"name":"sensori","snapshotAt":"2025-02-01T09:30:00Z","tables":[{"name":"letture","primaryKey":"id","columns":[{"name":"id","type":"bigint"},{"name":"valore","type":"numeric"}],"rows":[["1","12.50"]]}]}
```

Usa nomi di tabella/colonna in minuscolo, con lettere, cifre e underscore, iniziando con una lettera. Tipi: `text`, `bigint`, `numeric`, `boolean`, `date`, `timestamptz`, `uuid`. La chiave primaria è singola (`bigint`, `text` o `uuid`); ogni cella è una stringa o `null` per preservare precisione e valori mancanti. Un esportatore di qualsiasi altro motore può produrre questo stesso formato.

```sh
# Da un file SQLite fidato: esporta solo le tabelle richieste. In alternativa usa
# `csv /percorso/dati.csv --table letture` al posto di `sqlite ... --table letture`.
python3 local/export-snapshot.py sqlite /percorso/copia.sqlite --table letture \
  --at 2025-02-01T09:30:00Z > /percorso/privato/snapshot.json
awk -F= '$1=="SOURCE_UPLOAD_KEY"{print "Authorization: Bearer "$2}' .env | \
  curl --fail-with-body --header @- --header 'Content-Type: application/json' \
    --data-binary @/percorso/privato/snapshot.json http://127.0.0.1:3481/v1/snapshots
```

Usa il timestamp reale. CSV conserva le celle come testo; assegna i tipi desiderati nel manifest prima dell’upload. L’export SQLite non replica viste, vincoli relazionali o BLOB; assegna una chiave sintetica se non c’è una chiave singola utilizzabile. I convertitori sono per piccoli export locali. Con `201` tabelle e metadati sono pubblicati insieme e leggibili dal motore di analisi. `400` indica dati non validi, `401` token errato, `409` sorgente già occupata, `413` payload troppo grande. Un errore di import non pubblica dati parziali. Per disattivare l’endpoint riesegui il setup scegliendo `no` e riavvia.

## Portare un proprio dump PostgreSQL (alternativa all’API)

Prepara un archivio **fidato** PostgreSQL in formato custom (`pg_dump -Fc --schema=public --no-owner --no-acl`), con le sole tabelle e colonne che vuoi rendere disponibili all’agente. Non inserire password, token, dati personali non necessari o file di dump nel repository. Nessun download o import avviene automaticamente.

```sh
./local/import-dump.sh /percorso/al/tuo.dump YYYY-MM-DDTHH:MM:SSZ
```

Sostituisci il timestamp con l’istante reale dello snapshot in UTC. L'import installa lo schema `public` nel solo database sorgente locale vuoto e registra nome, checksum e data. Non sovrascrive uno snapshot già installato. Usa un ruolo di caricamento distinto dal lettore; il lettore ha accesso SELECT alle tabelle importate, non al database applicativo. Il restore non installa estensioni né ruoli e non è adatto a dump non fidati. Le estrazioni approvate richiedono una chiave primaria singola di tipo supportato.

## Abilitare chat AI e calcoli (facoltativo)

L’avvio base non chiama modelli e non avvia n8n. Per la chat metti in `.env` i **tuoi** `CODEX_BASE_URL` (base API compatibile con `/models` e `/responses`), `CODEX_API_KEY` e, se lo desideri, `CODEX_MODEL`. La scelta del provider determina dove vengono inviati i prompt e il contesto della chat.

L’estensione `compose.runtime.yaml` richiede una VM Docker locale che supporti Docker-in-Docker rootless. Il suo servizio `engine` richiede esplicitamente `privileged: true` nella VM: attivalo solo su una macchina di sviluppo fidata. Non monta il socket Docker del Mac. I workspace e il motore annidato utilizzano volumi dedicati; i container che eseguono codice dell’agente e SQL sono senza rete. Il pool SQL temporaneo del profilo locale è limitato a 2 GiB: usa un dump di prova ridotto. Non è una configurazione di produzione.

```sh
docker compose -f compose.yaml -f compose.runtime.yaml --profile analysis up -d --build web agent sql-engine worker
```

Per eseguire workflow approvati, avvia anche il tuo n8n vuoto: `docker compose --profile analysis up -d n8n`. Apri `http://127.0.0.1:5684` (se il browser deve usare un altro indirizzo, imposta `N8N_PUBLIC_URL` in `.env`), crea il tuo account locale e una API key con i permessi per leggere/creare/aggiornare/attivare/eliminare workflow, leggere e fermare esecuzioni. Salvala in `.env` come `N8N_API_KEY`. Crea queste tre credenziali **in questo n8n** e annota i rispettivi ID in `.env`:

| Variabile | Tipo | Configurazione locale |
| --- | --- | --- |
| `N8N_RAW_ID` | Postgres | Nome `Analytics raw · read only`, host `raw`, porta 5432, DB `snapshot`, utente `reader`, password `READER_PASS` |
| `N8N_MART_ID` | Postgres | Nome `Analysis marts`, host `db`, porta 5432, DB `workspace`, utente `mart`, password `MART_PASS` |
| `N8N_HEADER_ID` | Header Auth | Nome `Analysis internal access`, header `x-demo-key`, valore `INTERNAL_KEY` |

I valori delle password nella tabella sono i nomi delle variabili generate nel tuo `.env`. Per i due collegamenti PostgreSQL interni usa SSL disattivato. Non usare account amministrativi per i nodi del workflow.

```sh
docker compose -f compose.yaml -f compose.runtime.yaml --profile analysis up -d --build
```

Dopo modifiche a `.env` ripeti l'ultimo comando. Il primo calcolo richiede l'approvazione dall’interfaccia. Per fermare anche i servizi opzionali senza eliminare i volumi: `docker compose -f compose.yaml -f compose.runtime.yaml --profile analysis stop`.
