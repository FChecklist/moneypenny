// Owner tool for the daily exchange-rate table. Local only. The rate source is the real chain
// (er-api, then fawaz); set MNP_FX_SOURCE=stub for the offline stub (INR orders are refused on a stub rate).
//   node scripts/fx.js refresh      fetch today's rates (fixed for the UTC day)
//   node scripts/fx.js list         show recent rates
//   node scripts/fx.js override <code> <rate> "reason"   fix a bad day (kept in history); the rupee rate of ₹70.50 is "INR" then "70.5"
import { openDb, migrate } from '../src/db.js';
import { refreshRates, overrideRate, stubSource } from '../src/fx.js';
import { productionSource } from '../src/fx-sources.js';

const db = openDb(process.env.MNP_DB || '.data/dev.sqlite');
migrate(db);
const [cmd, cur, val, ...why] = process.argv.slice(2);
if (cmd === 'refresh') console.log(JSON.stringify(await refreshRates(db, process.env.MNP_FX_SOURCE === 'stub' ? stubSource : productionSource(), Date.now()), null, 2));
else if (cmd === 'override') console.log(JSON.stringify(await overrideRate(db, cur, Number(val), Date.now(), why.join(' '))));
else if (cmd === 'list') console.table(await db.all('SELECT id, currency, rate_x10000, source, status, datetime(valid_from/1000, \'unixepoch\') valid_from, note FROM fx_rate ORDER BY id DESC LIMIT 30'));
else console.log('Use: refresh | list | override <CUR> <rate> <reason>');
