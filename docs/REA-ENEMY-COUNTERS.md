# Enemy counters (native)

Research date: 2026-12-07. Target: `D:/YostarGames/Arknights_EN/GameAssembly.dll`
(SHA-256 `496be6f7bfe29f4b42c2a62269199e6fed697183086be773885fbe26474d8a26`), with the method/field linkage
from `tools/arkpedia/link-local-il2cpp.mjs` (`.cache/rea-arknights/linked-battle-methods.json`) and `llvm-objdump`.

## Fields

`Torappu.Battle.Scheduler` keeps two obscured counters:

| Field | Offset | Meaning |
|---|---|---|
| `m_finishedEnemiesCnt` | `0x2c` | every destroyed counted enemy |
| `m_killedEnemiesCnt` | `0x40` | destroyed enemies whose finish reason is a death |
| `<totalEnemiesCnt>k__BackingField` | `0x128` | planned total |

## Methods

- **`Scheduler.get_remainingEnemiesCnt`** (`0x1806e2bf0`): `totalEnemiesCnt - m_finishedEnemiesCnt`. This is what
  `BattleController.get_remainingEnemiesCnt` (`0x183993c80`) returns.
- **`Scheduler._OnUnitDestroyed(object)`** (`0x1806e1270`): after the enemy option checks (option bytes at +2 and
  +8 skip the counters), it always adds 1 to `m_finishedEnemiesCnt`. It adds 1 to `m_killedEnemiesCnt` when option
  byte +1 is set or `Entity.IfReasonIsDeath(get_finishReason())` holds. `Enemy.get_isOverrideKillCnt` and
  `get_isInvalidKilled` then branch to further counters.
- **`Entity.IfReasonIsDeath(FinishReason)`** (`0x183a1ccd0`): true for values 2, 3, 5 and 8: `HP_ZERO`,
  `FALLDOWN`, `DEADLIKE_WITHDRAW` and `HP_ZERO_WITH_NO_SOURCE` (declaration order of `Entity+FinishReason`).
  `REACH_EXIT`, `WITHDRAW` and `SILENT_WITHDRAW` are not deaths.
- **`Scheduler.MarkEnemyKilled(Enemy, bool)`** (`0x1806d9aa0`) raises both counters for the
  `MarkEnemyKilledAndUnharmful` and `SwitchSide` action nodes and a Boss Rush checkpoint, without a destruction.
- `BattleController.OnEnemyFinished` forwards to the game mode; `DefaultGameMode.OnEnemyFinished`
  (`0x18096c460`) only calls its hotfix delegate.

Each of these methods first checks an XLua hotfix delegate; which hotfixes are installed at run time is unknown.

## Simulator

`BattleCore.finishedEnemies` counts counted enemies removed for any reason, and the HUD's enemy reading
(`shared/arkpedia/battle-hud.js`) shows it over the total. `killed` stays the defeated count. Before this change
the HUD showed `killed + leakedCount`, so a self-destructing enemy (15-4's Worry-Free Cargo Helpers) never
resolved and a cleared stage could end on 26/30.

Not changed: whether each simulated non-`killed` removal (`explode`, `withdraw`, …) should also give kill credit.
That needs the original finish reason of each mechanic.
