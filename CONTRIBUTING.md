# Contribuire ad Analysis Harness

Per segnalare un problema, apri una issue con il comportamento atteso, quello osservato e i passi minimi per riprodurlo. Usa dati sintetici: non allegare dump reali, conversazioni private, chiavi API o file `.env`.

Per proporre una modifica:

1. Fai un fork e crea un branch da `main`.
2. Con Python 3, Docker e Docker Compose disponibili, esegui `./local/start.sh`. Per lavorare sull’interfaccia non servono dati o credenziali AI. Per i servizi opzionali vedi il [README](README.md).
3. Verifica il comportamento che hai modificato. Per l’import degli snapshot, dopo la build esegui `bash tests/snapshot-smoke.sh`: usa un progetto Compose di test separato.
4. Apri una pull request che spieghi cosa cambia, perché e come l’hai verificato. Un esempio riproducibile è più utile di una descrizione lunga.

Inviando una pull request accetti che il tuo contributo sia distribuito sotto la [licenza MIT del progetto](LICENSE). Includi solo materiale che hai il diritto di contribuire; per nuove risorse di terzi indica fonte e licenza.
