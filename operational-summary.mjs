import { hasCaptureCandidates, publicationSignalCount } from "./verification-evidence.mjs";
import { toTaipeiCompactDate, toCompactDate, compactToIsoDate } from "./date-utils.mjs";
import { currentVerificationIdentity, verificationPublicationKey } from "./verification-policy.mjs";



export function createOperationalSummary({ benchmarkMemoKey, compareVerificationAttempts }) {
  // 公開維護摘要僅讀小型 metadata，不複製整份 DB、不解析 observations/evidenceBlob。
  // 待補數是已保存紀錄的工作狀態，沒有推定交易日、成熟度或個人資料統計。
  function summarizeOperationalStatus(db, { today = toTaipeiCompactDate() } = {}) {
    const asOf = compactToIsoDate(today);
    if (!db) return { asOf, captures: null, input: null, history: null };
    const manifests = Object.values(db.verificationCaptures || {});
    const store = db.verificationPublications || {};
    const timestamp = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
    const reason = item => item?.reason === 'reference-not-today' ? 'reference-not-today'
      : item?.status === 'failed' ? 'source-unavailable' : item?.status === 'incomplete' ? 'input-incomplete' : null;
    const formal = capture => capture?.kind === 'formal' && capture.complete === true;
    const publication = capture => ({ status: 'published', tradeDate: compactToIsoDate(toCompactDate(capture.tradeDate)),
      signalCount: publicationSignalCount(capture),
      availableConfirmedAt: timestamp(capture.availableConfirmedAt) });
    const captures = Object.fromEntries(['overnight', 'swing'].map(strategy => {
      const version = currentVerificationIdentity(strategy).selectionVersion;
      const key = verificationPublicationKey(strategy, today, version);
      const current = store.captures?.[store.current?.[key]];
      const latest = Object.values(store.current || {}).map(id => store.captures?.[id]).filter(capture => formal(capture) && capture.strategy === strategy
          && capture.identity?.selectionVersion === version && toCompactDate(capture.tradeDate) <= today)
        .sort((a, b) => String(b.tradeDate).localeCompare(String(a.tradeDate)))[0];
      const attempt = manifests.filter(item => item.strategy === strategy && item.canonical
        && toCompactDate(item.tradeDate) === today && ['failed', 'incomplete', 'not-captured'].includes(item.status)
        && (!item.identity?.selectionVersion || item.identity.selectionVersion === version)).sort(compareVerificationAttempts)[0];
      return [strategy, { today: formal(current) ? publication(current) : { status: attempt?.status || 'unknown',
        reason: reason(attempt), attemptedAt: timestamp(attempt?.lastAttemptedAt || attempt?.capturedAt) },
        latest: latest ? publication(latest) : null }];
    }));
    const inputAttempt = manifests.filter(item => item.stage === 'reference' && toCompactDate(item.tradeDate) === today)
      .sort(compareVerificationAttempts)[0];
    const snapshots = db.signalSnapshots || [];
    const swing = Object.values(db.swingVerification || {}).flat();
    const benchmarkCounts = { total: 0, pending: 0, unavailable: 0, complete: 0 };
    const currentIds = new Set(Object.values(store.current || {}));
    for (const capture of manifests) {
      if (!currentIds.has(capture.captureId) || !capture.fullRecord || capture.kind !== 'formal' || !capture.canonical
        || !hasCaptureCandidates(capture)) continue;
      const memo = db.verificationBenchmarks?.memos?.[benchmarkMemoKey(capture)];
      benchmarkCounts.total += 1;
      const blocked = memo?.status === 'unavailable' || memo?.reason === 'official-calendar-source-unavailable';
      benchmarkCounts[memo?.status === 'complete' ? 'complete' : blocked ? 'unavailable' : 'pending'] += 1;
    }
    return { asOf, captures,
      input: inputAttempt ? { status: ['failed', 'incomplete'].includes(inputAttempt.status) ? inputAttempt.status : 'unknown',
        reason: reason(inputAttempt), attemptedAt: timestamp(inputAttempt.lastAttemptedAt || inputAttempt.capturedAt) } : null,
      history: { scope: 'all-stored-versions',
        overnight: { total: snapshots.length, withoutFinal: snapshots.filter(snapshot =>
          ![snapshot.observed, ...(snapshot.observationRevisions || [])].some(item => item?.complete === true && item.status === 'final')).length },
        swing: { total: swing.length, pending: swing.filter(entry => entry.status === 'pending').length },
        benchmarks: benchmarkCounts } };
  }

  return { summarizeOperationalStatus };
}
