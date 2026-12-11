import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ClipboardPaste, X } from 'lucide-react';
import { BodyPortal } from '../../components/ui/BodyPortal';
import * as questionApi from '../../api/checkupQuestions';
import type { MacroArea } from '../../api/checkupQuestions';
import {
  FIELD_ID_PATTERN,
  letterFor,
  sectionRef,
  stripMacroLetter,
  stripSectionNumber,
  suggestFieldId,
  type QuestionClipboard,
} from './clipboard';

interface Props {
  clipboard: QuestionClipboard;
  targetModel: { id: string; label: string };
  /** Struttura completa del modello di arrivo (non filtrata dalla ricerca). */
  macroAreas: MacroArea[];
  initialMacroId?: number;
  initialSectionId?: number;
  onClose: () => void;
  onPasted: () => void;
}

interface Shift {
  from: string;
  to: string;
  label: string;
}

export function QuestionPasteDialog({
  clipboard,
  targetModel,
  macroAreas,
  initialMacroId,
  initialSectionId,
  onClose,
  onPasted,
}: Props) {
  const { kind } = clipboard;
  const allSections = useMemo(
    () => macroAreas.flatMap((macro, mi) => (macro.sections || []).map((section, si) => ({ macro, mi, section, si }))),
    [macroAreas],
  );
  const [macroId, setMacroId] = useState<number | undefined>(initialMacroId ?? macroAreas[0]?.id);
  const [sectionId, setSectionId] = useState<number | undefined>(initialSectionId ?? allSections[0]?.section.id);

  const macroIndex = macroAreas.findIndex((m) => m.id === macroId);
  const targetSectionEntry = allSections.find((e) => e.section.id === sectionId);

  // Elementi già presenti nel punto di arrivo, nell'ordine attuale.
  const siblingsCount =
    kind === 'area'
      ? macroAreas.length
      : kind === 'section'
        ? macroAreas[macroIndex]?.sections?.length ?? 0
        : targetSectionEntry?.section.fields?.length ?? 0;
  const [position, setPosition] = useState(siblingsCount);
  useEffect(() => setPosition(siblingsCount), [siblingsCount]);

  const refAt = (index: number) =>
    kind === 'area' ? letterFor(index) : kind === 'section' ? sectionRef(macroIndex, index) : `${index + 1}`;

  const positionOptions = Array.from({ length: siblingsCount + 1 }, (_, i) => {
    if (kind === 'fields') {
      const field = targetSectionEntry?.section.fields?.[i];
      return { value: i, label: field ? `Domanda ${i + 1}, prima di "${field.label}"` : `Domanda ${i + 1}, in coda` };
    }
    const sibling = kind === 'area' ? macroAreas[i] : macroAreas[macroIndex]?.sections?.[i];
    const siblingLabel = sibling ? ('label' in sibling ? stripMacroLetter(sibling.label) : stripSectionNumber(sibling.title)) : '';
    return {
      value: i,
      label: sibling ? `${refAt(i)}, prima di "${siblingLabel}"` : `${refAt(i)}, in coda`,
    };
  });

  const shifts: Shift[] =
    kind === 'area'
      ? macroAreas.slice(position).map((m, k) => ({ from: letterFor(position + k), to: letterFor(position + k + 1), label: stripMacroLetter(m.label) }))
      : kind === 'section'
        ? (macroAreas[macroIndex]?.sections || [])
            .slice(position)
            .map((s, k) => ({ from: sectionRef(macroIndex, position + k), to: sectionRef(macroIndex, position + k + 1), label: stripSectionNumber(s.title) }))
        : [];

  // field_Id: il database li vuole unici su TUTTI i modelli, quindi li confronto con tutti.
  const [usedIds, setUsedIds] = useState<Set<string> | null>(null);
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    questionApi
      .getAllFieldIds()
      .then((ids) => setUsedIds(new Set(ids.map((id) => id.toLowerCase()))))
      .catch(() => setLoadError('Impossibile caricare i field_Id esistenti: riprova.'));
  }, []);

  const suggestAll = (used: Set<string>, prefix = '') => {
    const taken = new Set(used);
    const out: Record<number, string> = {};
    for (const f of clipboard.fields) {
      out[f.id] = suggestFieldId(`${prefix}${f.fieldId}`, taken);
      taken.add(out[f.id].toLowerCase());
    }
    return out;
  };
  const [fieldIds, setFieldIds] = useState<Record<number, string>>({});
  useEffect(() => {
    if (usedIds) setFieldIds(suggestAll(usedIds));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usedIds]);
  const [prefix, setPrefix] = useState('');
  const fieldErrors = useMemo(() => {
    const errors: Record<number, string> = {};
    if (!usedIds) return errors;
    const seen = new Map<string, number>();
    for (const f of clipboard.fields) {
      const value = (fieldIds[f.id] || '').trim();
      const key = value.toLowerCase();
      if (!value) errors[f.id] = 'Obbligatorio';
      else if (!FIELD_ID_PATTERN.test(value)) errors[f.id] = 'Solo lettere, numeri e _';
      else if (usedIds?.has(key)) errors[f.id] = 'Già usato (in questo o in un altro modello)';
      else if (seen.has(key)) errors[f.id] = 'Ripetuto';
      seen.set(key, f.id);
    }
    return errors;
  }, [clipboard.fields, fieldIds, usedIds]);

  const [usage, setUsage] = useState<{ clienti: number } | null>(null);
  useEffect(() => {
    questionApi.getModelUsage(targetModel.id).then(setUsage).catch(() => setUsage(null));
  }, [targetModel.id]);

  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState('');
  const destinationMissing = (kind === 'section' && macroIndex < 0) || (kind === 'fields' && !targetSectionEntry);
  const canSubmit = !submitting && !destinationMissing && usedIds !== null && Object.keys(fieldErrors).length === 0;

  const result =
    kind === 'fields'
      ? `${clipboard.fields.length === 1 ? 'La domanda sarà' : 'Le domande saranno'} inserite dalla posizione ${position + 1} della sotto-area ${
          targetSectionEntry ? sectionRef(targetSectionEntry.mi, targetSectionEntry.si) : ''
        }`
      : `${kind === 'area' ? 'L\'area' : 'La sotto-area'} diventerà ${refAt(position)}`;

  const submit = async () => {
    setSubmitting(true);
    setServerError('');
    try {
      await questionApi.pasteItems({
        targetModelId: targetModel.id,
        kind,
        sourceIds: clipboard.sourceIds,
        targetMacroAreaId: kind === 'section' ? macroId : undefined,
        targetSectionId: kind === 'fields' ? sectionId : undefined,
        position,
        fieldIds: Object.fromEntries(clipboard.fields.map((f) => [String(f.id), (fieldIds[f.id] || '').trim()])),
      });
      onPasted();
    } catch (err: any) {
      setServerError(err?.message || 'Errore durante l\'incolla');
      setSubmitting(false);
    }
  };

  const selectClass = 'mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900';

  return (
    <BodyPortal>
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4">
        <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-2xl">
          <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Incolla in "{targetModel.label}"</h2>
              <p className="mt-0.5 text-sm text-slate-500">
                {clipboard.title} · dal modello "{clipboard.sourceModelLabel}"
              </p>
            </div>
            <button onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Chiudi">
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="space-y-5 overflow-y-auto px-6 py-5">
            {kind === 'section' && (
              <label className="block text-sm font-medium text-slate-700">
                Area di arrivo
                <select className={selectClass} value={macroId ?? ''} onChange={(e) => setMacroId(Number(e.target.value))}>
                  {macroAreas.map((m, i) => (
                    <option key={m.id} value={m.id}>
                      {letterFor(i)} - {stripMacroLetter(m.label)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {kind === 'fields' && (
              <label className="block text-sm font-medium text-slate-700">
                Sotto-area di arrivo
                <select className={selectClass} value={sectionId ?? ''} onChange={(e) => setSectionId(Number(e.target.value))}>
                  {allSections.map((e) => (
                    <option key={e.section.id} value={e.section.id}>
                      {sectionRef(e.mi, e.si)} - {stripSectionNumber(e.section.title)}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {!destinationMissing && (
              <label className="block text-sm font-medium text-slate-700">
                Posizione
                <select className={selectClass} value={position} onChange={(e) => setPosition(Number(e.target.value))}>
                  {positionOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {!destinationMissing && (
              <div className="rounded-lg border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-sm">
                <div className="font-semibold text-indigo-800">{result}</div>
                {shifts.length > 0 && (
                  <div className="mt-2">
                    <div className="text-xs font-medium text-indigo-700">Scaleranno di una posizione:</div>
                    <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
                      {shifts.map((s) => (
                        <li key={s.from}>
                          <span className="font-mono">{s.from}</span> → <span className="font-mono font-semibold">{s.to}</span>{' '}
                          {s.label}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {kind === 'fields' && position < siblingsCount && (
                  <div className="mt-1 text-xs text-slate-600">Le domande successive scenderanno di {clipboard.fields.length}.</div>
                )}
              </div>
            )}

            {usage && usage.clienti > 0 && shifts.length > 0 && (
              <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <div>
                  Questo modello è usato da <strong>{usage.clienti}</strong> {usage.clienti === 1 ? 'cliente' : 'clienti'}: le{' '}
                  {kind === 'area' ? 'aree' : 'sotto-aree'} indicate sopra cambieranno numero anche nei loro questionari. Risposte,
                  validazioni e owner restano collegati.
                </div>
              </div>
            )}

            {clipboard.fields.length > 0 && (
              <div>
                <div className="text-sm font-medium text-slate-700">field_Id delle domande ({clipboard.fields.length})</div>
                <p className="text-xs text-slate-500">
                  Deve essere unico in tutti i modelli. Copiando da un altro modello l'originale esiste già: usa un prefisso comune
                  (es. il codice del modello di arrivo) oppure modifica le singole righe.
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value)}
                    placeholder="Prefisso, es. m231_"
                    className="w-48 rounded-md border border-slate-200 px-2 py-1 font-mono text-sm"
                    aria-label="Prefisso comune per i field_Id"
                  />
                  <button
                    type="button"
                    disabled={!usedIds}
                    onClick={() => usedIds && setFieldIds(suggestAll(usedIds, prefix.trim()))}
                    className="rounded-md bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50"
                  >
                    Applica a tutte
                  </button>
                </div>
                {!usedIds && !loadError && <div className="mt-2 text-xs text-slate-500">Caricamento dei field_Id esistenti...</div>}
                {loadError && <div className="mt-2 text-xs text-rose-600">{loadError}</div>}
                <div className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {clipboard.fields.map((f) => (
                    <div key={f.id} className="grid grid-cols-1 gap-2 px-3 py-2 sm:grid-cols-2 sm:items-center">
                      <div className="min-w-0">
                        <div className="truncate text-sm text-slate-800" title={f.label}>
                          {f.label}
                        </div>
                        <div className="truncate text-[11px] text-slate-400">
                          {f.sectionTitle} · originale <span className="font-mono">{f.fieldId}</span>
                        </div>
                      </div>
                      <div>
                        <input
                          value={fieldIds[f.id] ?? ''}
                          onChange={(e) => setFieldIds((prev) => ({ ...prev, [f.id]: e.target.value }))}
                          className={`w-full rounded-md border px-2 py-1 font-mono text-sm ${
                            fieldErrors[f.id] ? 'border-rose-300 bg-rose-50' : 'border-slate-200'
                          }`}
                          aria-label={`field_Id per ${f.label}`}
                        />
                        {fieldErrors[f.id] && <div className="mt-0.5 text-[11px] text-rose-600">{fieldErrors[f.id]}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {serverError && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{serverError}</div>}
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-200 px-6 py-4">
            <button onClick={onClose} className="rounded-lg bg-slate-100 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200">
              Annulla
            </button>
            <button
              onClick={submit}
              disabled={!canSubmit}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <ClipboardPaste className="h-4 w-4" />
              {submitting ? 'Incollo...' : 'Incolla'}
            </button>
          </div>
        </div>
      </div>
    </BodyPortal>
  );
}
