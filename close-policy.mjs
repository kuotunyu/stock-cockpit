import { previousScheduledTradingDate } from "./trading-calendar.mjs";
import { toCompactDate } from "./date-utils.mjs";
import { OVERNIGHT_FORMULA_VERSION, SWING_FORMULA_VERSION, verificationPublicationKey } from "./verification-policy.mjs";

// 某策略在某個收盤日是否已有 canonical formal capture（排程「該不該跑」與「跑完有沒有落盤」共用同一個判準）。
export function hasFormalCapture(db, strategy, tradeDate) {
  const key = verificationPublicationKey(strategy, tradeDate, strategy === 'swing' ? SWING_FORMULA_VERSION : OVERNIGHT_FORMULA_VERSION);
  const store = db?.verificationPublications;
  const capture = store?.captures?.[store?.current?.[key]];
  return capture?.kind === 'formal' && capture.complete === true;
}

// 純決策：這一輪該不該跑、缺什麼。reference 的 asOf 是 ISO 日期字串。
// 2026-09-16 起認「兩市場對齊的收盤日」，不再只認「今天」：那天證交所整批收盤檔（STOCK_DAY_ALL）到 20 點多還是前一日、
// 隔天早上才更新，以前這種日子伺服器明明開著也永遠沒有正式快照（隔天看到「對齊日 ≠ 今天」就跳過）。
// 對齊日是今天 → 照舊；是今天的前一個排定交易日且還缺正式快照 → 補採（builder 本來就以資料日落盤、不看牆上日期，
// 發布時刻另有 publicationStartedAt 如實記錄，畫面上有人開 App 本來就會這樣補）；更早的不回補——整批收盤檔只有最新一天，也回不了。
export function closeTasksDue({ today, reference, db, lastRunDay, holidayRows = [] }) {
  if (!today) return { due: false, reason: "no-date" };
  if (lastRunDay === today) return { due: false, reason: "already-ran" };
  const twse = toCompactDate(reference?.markets?.twse?.asOf || "") || "";
  const tpex = toCompactDate(reference?.markets?.tpex?.asOf || "") || "";
  if (!reference?.coverageComplete || !twse || twse !== tpex) return { due: false, reason: "reference-not-today" };
  const backfill = twse !== today;
  if (backfill && twse !== previousScheduledTradingDate(today, holidayRows)) return { due: false, reason: "reference-not-today" };
  const needOvernight = !hasFormalCapture(db, 'overnight', twse);
  const needSwing = !hasFormalCapture(db, 'swing', twse);
  // 前一日已經落盤、今天的檔還沒到：跟以前一樣當「今天的資料還沒齊」（會記今天的 reference attempt）。
  if (backfill && !needOvernight && !needSwing) return { due: false, reason: "reference-not-today" };
  return { due: true, reason: backfill ? "backfill" : "ok", tradeDate: twse, needOvernight, needSwing };
}
