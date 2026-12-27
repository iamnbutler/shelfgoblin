/** Only bounded counters and a closed set of states may cross the runner boundary. */
const stages = /** @type {const} */ ([
  ['discovery', 'Publisher indexes', 2], ['sources', 'Publisher and author pages', 25],
  ['audio', 'Recording checks', 25], ['extract', 'Description extraction', 10],
  ['assess', 'Metadata assessment', 10], ['cover', 'Cover checks', 6],
  ['readerAcquire', 'Review samples', 3], ['readerEnrich', 'Reader analysis', 6],
  ['bibliography', 'Edition lookups', 3], ['maintenance', 'Additional recording checks', 150]
]);
const signals = new Map([
  ['authentication', 'Authentication failed'], ['configuration', 'Configuration missing or unavailable'],
  ['rate-limit', 'Rate limited'], ['interrupted', 'Interrupted'], ['source-blocked', 'Source blocked']
]);
const failures = new Map([
  ['access', 'Worker access unavailable'], ['window', 'Outside the catalog run window'],
  ['restore', 'Private backup could not be restored or verified'],
  ['preflight', 'Checkout or checkpoint preflight failed'],
  ['work', 'Processing stopped. Private progress was checkpointed'],
  ['export', 'Export or consistency checks failed. Private progress was checkpointed'],
  ['replay-export', 'Could not export the verified checkpoint. No source or paid work was attempted'],
  ['checkpoint', 'Private checkpoint could not be confirmed. Review it before retrying paid work'],
  ['publication', 'Publication could not be confirmed. Check public main before retrying']
]);
// Only these locally defined labels can reach a public annotation or summary.
const checkpointSteps = new Map([
  ['database', 'opening the restored database'], ['history', 'retaining source history'],
  ['backup', 'SQLite backup and asset copy'], ['verify', 'snapshot verification'],
  ['credentials', 'credential check'], ['pack', 'archive creation and checksum'],
  ['roundtrip', 'archive restore and verification'], ['privacy', 'repository visibility check'],
  ['upload', 'asset upload'], ['draft', 'draft verification'],
  ['base', 'confirming the previous checkpoint'], ['promote', 'release promotion'],
  ['published', 'published release verification']
]);
const paidHolds = new Map([
  ['unconfirmed', 'Paid enrichment held pending review of an earlier checkpoint. Free work continued.'],
  ['unavailable', 'Paid enrichment held because the checkpoint review status was unavailable. Free work continued.']
]);
const providerNames = new Map([['openai', 'OpenAI'], ['jev', 'Jev'], ['both', 'OpenAI and Jev']]);

/** @param {unknown} value */
function deferralWarning(value) {
  const name = typeof value === 'string' && providerNames.get(value);
  if (name) return name + ' calls paused for this run after two uncertain outcomes per provider. Unsent work remains eligible next run';
}

/** A saved checkpoint can contain unresolved requests even on a free run.
 * @param {unknown} count */
function purchaseWarning(count) {
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1 || count > 100) return;
  const amount = count === 100 ? '100+' : String(count);
  return `Automatic retries blocked for ${amount} paid ${count === 1 ? 'request' : 'requests'} pending private reconciliation`;
}

/** @param {string} tail */
export function failureNotice(tail) {
  try {
    const result = JSON.parse(tail.trimEnd().split('\n').at(-1) ?? '');
    if (result?.ok === false && result.phase === 'checkpoint' && checkpointSteps.has(result.step)) {
      const earlier = result.earlier === 'work' ? ' Processing also failed.' :
        result.earlier === 'export' ? ' Export also failed.' : '';
      return 'Private checkpoint failed during ' + checkpointSteps.get(result.step) + '.' + earlier +
        ' Review the checkpoint before retrying paid work';
    }
    if (result?.ok === false && failures.has(result.phase)) {
      const warning = purchaseWarning(result.pendingPurchases);
      const paused = deferralWarning(result.deferredProviders);
      const saved = ['work', 'export', 'publication'].includes(result.phase);
      return failures.get(result.phase) + (saved && warning ? '. ' + warning : '') + (saved && paused ? '. ' + paused : '');
    }
  } catch { /* Never interpolate the exception or the captured log. */ }
  return 'Catalog processing failed. Check the private checkpoint before retrying paid work';
}

/** @param {string} tail
 * @param {boolean} [expectReplay] */
export function stageSummary(tail, expectReplay = false) {
  const invalid = () => new Error('Missing or invalid stage report.');
  let result;
  try { result = JSON.parse(tail.trimEnd().split('\n').at(-1) ?? ''); } catch { throw invalid(); }
  if (result?.ok !== true || result.privateCheckpoint !== true || typeof result.noEnrich !== 'boolean') throw invalid();
  if ((result.replay ?? false) !== expectReplay || (expectReplay && !result.noEnrich)) throw invalid();
  const hold = paidHolds.get(result.paidHold);
  if (result.paidHold !== undefined && (!hold || !result.noEnrich || expectReplay)) throw invalid();
  const pending = purchaseWarning(result.pendingPurchases);
  if (result.pendingPurchases !== undefined && (!pending || expectReplay)) throw invalid();
  const deferral = deferralWarning(result.deferredProviders);
  if (result.deferredProviders !== undefined && (!deferral || result.noEnrich)) throw invalid();
  const lines = [hold ?? (expectReplay ? 'Republished the verified checkpoint without acquisition or enrichment.' : result.noEnrich ? 'Paid enrichment was disabled.' : 'Paid enrichment was enabled.'),
    ...(pending ? ['', pending + '.'] : []),
    ...(deferral ? ['', deferral + '.'] : []),
    '', '| Stage | Attempts | Completed | Errors | Review | Status |', '|---|---:|---:|---:|---:|---|'];
  const warnings = hold ? [hold] : [];
  if (pending) warnings.push(pending + '.');
  if (deferral) warnings.push(deferral + '.');
  // The per-provider pause can span several productive stages. It applies
  // only to this run, independently of the retained count awaiting review.
  let degraded = !!deferral;
  for (const [key, label, limit] of stages) {
    const stage = result.stages?.[key];
    // Older checkpoints predate one or both optional stages.
    const optional = key === 'maintenance' || key === 'bibliography';
    if (optional && stage === undefined) continue;
    if (!stage) throw invalid();
    const { attempted, completed, errors, review, stopped } = stage;
    if (expectReplay && (attempted !== 0 || stopped !== undefined)) throw invalid();
    const paid = ['extract', 'assess', 'cover', 'readerEnrich'].includes(key);
    if (![attempted, completed, errors, review].every(n => Number.isSafeInteger(n) && n >= 0 && n <= limit)
      || completed + errors > attempted || (key === 'discovery' ? completed + errors + review > attempted : review > errors)
      || (stopped !== undefined && !signals.has(stopped)) || (paid && result.noEnrich && attempted > 0)) throw invalid();
    if (optional && completed + errors !== attempted) throw invalid();
    const paused = result.stages.bibliography !== undefined && (key === 'readerAcquire' || key === 'readerEnrich');
    if (paused && (attempted !== 0 || stopped !== undefined)) throw invalid();
    const outage = attempted > 0 && !completed && errors > review;
    const allHeld = attempted > 0 && review === attempted;
    const heldBatch = allHeld && attempted >= 5;
    const deferredCover = deferral && key === 'cover' && completed + errors < attempted;
    const status = signals.get(stopped) ?? (paused || (paid && result.noEnrich) ? 'Disabled'
      : !attempted ? 'No attempts'
      : allHeld ? 'All attempts held for review'
      : deferredCover && !outage ? 'Deferred'
      : !completed ? 'No successful attempts'
      : review || errors ? 'Partial' : 'OK');
    lines.push(`| ${label} | ${attempted} | ${completed} | ${errors} | ${review} | ${status} |`);
    if (stopped || outage || heldBatch) warnings.push(`${label} — ${status}`);
    if (heldBatch || ['authentication', 'configuration', 'interrupted'].includes(stopped)
      || (paid && (stopped === 'rate-limit' || outage)) || ((key === 'audio' || key === 'sources') && outage)) degraded = true;
  }
  if (degraded) lines.push('', 'A required stage needs attention. Validated data may still be deployed safely.');
  return { degraded, warnings, markdown: lines.join('\n') };
}
