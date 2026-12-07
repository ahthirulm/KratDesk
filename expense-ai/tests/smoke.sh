#!/usr/bin/env bash
# End-to-end API smoke test against `wrangler pages dev` (default http://localhost:8799). Needs a FRESH local DB.
B=${1:-http://localhost:8799}; J=/tmp/sw-jar; rm -f $J-*
H=(-H 'content-type: application/json' -H 'x-requested-with: spendwise')
req(){ local jar=$1 m=$2 p=$3 d=$4; curl -s -b $J-$jar -c $J-$jar -X $m "${H[@]}" "$B/api$p" ${d:+-d "$d"}; echo; }
T=2026-12-07
echo "--setup";            req a POST /setup '{"token":"setup-123","username":"admin","display_name":"Admin","password":"Correct-Horse-9","currency":"LKR"}'
echo "--bad setup again";  req a POST /setup '{"token":"setup-123","username":"x1x","display_name":"X","password":"Correct-Horse-9"}'
echo "--create user";      OUT=$(req a POST /admin/users '{"username":"amma","display_name":"Amma","base_currency":"LKR"}'); echo $OUT
TP=$(echo $OUT | sed 's/.*temp_password":"\([^"]*\)".*/\1/'); AMMA_ID=$(echo $OUT | sed 's/.*"id":"\([^"]*\)".*/\1/')
echo "--user blocked until pw change"; req b POST /login "{\"username\":\"amma\",\"password\":\"$TP\"}"; req b GET /bootstrap
echo "--change pw";        req b POST /password "{\"current\":\"$TP\",\"password\":\"Another-Pass-77\"}"
echo "--non-admin on admin"; req b GET /admin/users
echo "--AI record";        req a POST /ai/record "{\"text\":\"bought shoe for 25000LKR today\",\"today\":\"$T\"}"
req a POST /ai/record "{\"text\":\"lunch 1200 and bus 80; netflix \$15 yesterday\",\"today\":\"$T\"}"
echo "--account";          AC=$(req a POST /accounts '{"name":"Commercial Bank","type":"bank","opening_balance":100000}'); echo $AC
AID=$(echo $AC | sed 's/.*"id":"\([^"]*\)".*/\1/')
req a POST /ai/record "{\"text\":\"received salary 150000 today\",\"today\":\"$T\",\"account_id\":\"$AID\"}" >/dev/null
req a GET /accounts
echo "--goal";             GL=$(req a POST /goals '{"name":"Laptop","target":300000,"deadline":"2027-06-30"}'); GID=$(echo $GL | sed 's/.*"id":"\([^"]*\)".*/\1/')
req a POST /goals/$GID/contribute "{\"amount\":50000,\"date\":\"$T\"}"; req a GET "/goals?today=$T"
echo "--report";           req a GET "/reports?from=2026-12-01&to=2026-12-31&today=$T" | head -c 700; echo
echo "--summary (no AI)";  req a POST /ai/summary "{\"today\":\"$T\"}"
echo "--group rent split"; G=$(req a POST /groups '{"name":"House","currency":"LKR"}'); GR=$(echo $G | sed 's/.*"id":"\([^"]*\)".*/\1/')
req a POST /groups/$GR/members '{"username":"amma"}'
req a POST /groups/$GR/expenses "{\"title\":\"Rent\",\"amount\":90000,\"date\":\"$T\",\"category\":\"Rent & Housing\",\"split_mode\":\"percent\",\"parts\":[{\"user_id\":\"$AMMA_ID\",\"value\":40},{\"user_id\":\"ADMINID\",\"value\":60}]}" | head -c 200; echo
req a GET /groups/$GR | head -c 900; echo
echo "--loan";             req a POST /loans '{"username":"amma","direction":"lent","amount":5000,"date":"2026-12-07"}'
LN=$(req b GET /loans); echo $LN | head -c 400; echo
echo "--privacy: amma sees none of admin's expenses"; req b GET /expenses
echo "--csrf header missing"; curl -s -X POST -b $J-a "$B/api/expenses" -H 'content-type: application/json' -d '{}'; echo
echo "--cross-origin";  curl -s -X POST -b $J-a "$B/api/expenses" -H 'content-type: application/json' -H 'x-requested-with: spendwise' -H 'origin: https://evil.com' -d '{}'; echo
echo "--brute force";   for i in 1 2 3 4 5 6; do curl -s -X POST "${H[@]}" "$B/api/login" -d '{"username":"admin","password":"wrongwrong1"}'; echo; done
