import { useMemo, useState } from 'react';

export interface MacroAreaNode {
  code: string;
  label: string;
  sections?: { code: string; title: string }[];
}

interface Props {
  macroAreas: MacroAreaNode[];
  assignments: string[];
  owner: string[];
  /** Se true l'assegnazione è "tutte le aree": si sceglie solo l'owner. */
  assignAll: boolean;
  disabled?: boolean;
  onChange: (next: { assignments: string[]; owner: string[] }) => void;
}

function Cell({
  checked,
  disabled,
  onChange,
  label,
  title,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
  label: string;
  title?: string;
}) {
  return (
    <div className="flex justify-center">
      <input
        type="checkbox"
        aria-label={label}
        title={title}
        className="h-5 w-5 sm:h-4 sm:w-4 rounded border-slate-300 text-indigo-600 disabled:opacity-40"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </div>
  );
}

/**
 * Selettore unico per assegnazione ("può lavorare") e owner, con granularità mista
 * (area intera vs singola sotto-area) ed esclusività: per una stessa area o l'area
 * intera o le sue sotto-aree.
 *
 * Una sola lista, una riga per area con due colonne (Assegnata / Owner); le sotto-aree
 * si aprono sotto la riga con le stesse due colonne. Solo presentazione: la logica
 * di assegnazione/owner e i dati salvati restano identici.
 */
export function AreaScopeSelector({ macroAreas, assignments, owner, assignAll, disabled, onChange }: Props) {
  const aSet = new Set(assignments);
  const oSet = new Set(owner);
  const secs = (m: MacroAreaNode) => m.sections ?? [];

  // All'apertura si espandono le aree che hanno già sotto-aree assegnate/owner.
  const [expanded, setExpanded] = useState<Set<string>>(
    () =>
      new Set(
        macroAreas
          .filter((m) => secs(m).some((s) => assignments.includes(s.code) || owner.includes(s.code)))
          .map((m) => m.code),
      ),
  );
  const [query, setQuery] = useState('');

  const toggleExpand = (code: string) =>
    setExpanded((e) => {
      const n = new Set(e);
      n.has(code) ? n.delete(code) : n.add(code);
      return n;
    });

  const emit = (a: Set<string>, o: Set<string>) => onChange({ assignments: Array.from(a), owner: Array.from(o) });

  // ── Assegnazione ───────────────────────────────────────────────────────────
  const toggleMacroAssign = (m: MacroAreaNode, checked: boolean) => {
    const a = new Set(aSet);
    const o = new Set(oSet);
    secs(m).forEach((s) => {
      a.delete(s.code);
      o.delete(s.code);
    });
    if (checked) a.add(m.code);
    else {
      a.delete(m.code);
      o.delete(m.code);
    }
    emit(a, o);
  };
  const toggleSubAssign = (m: MacroAreaNode, code: string, checked: boolean) => {
    const a = new Set(aSet);
    const o = new Set(oSet);
    a.delete(m.code); // passando alle sotto-aree, niente area intera
    o.delete(m.code);
    if (checked) a.add(code);
    else {
      a.delete(code);
      o.delete(code);
    }
    emit(a, o);
  };
  /** Scorciatoia: equivale a (de)selezionare l'area intera di ogni macro area. */
  const setAllAssigned = (checked: boolean) => {
    const a = new Set(aSet);
    const o = new Set(oSet);
    macroAreas.forEach((m) => {
      secs(m).forEach((s) => {
        a.delete(s.code);
        o.delete(s.code);
      });
      if (checked) a.add(m.code);
      else {
        a.delete(m.code);
        o.delete(m.code);
      }
    });
    emit(a, o);
  };

  // ── Owner ──────────────────────────────────────────────────────────────────
  const toggleMacroOwner = (m: MacroAreaNode, checked: boolean) => {
    const o = new Set(oSet);
    secs(m).forEach((s) => o.delete(s.code)); // esclusività: area intera vs sotto-aree
    if (checked) o.add(m.code);
    else o.delete(m.code);
    emit(new Set(aSet), o);
  };
  const toggleSubOwner = (m: MacroAreaNode, code: string, checked: boolean) => {
    const o = new Set(oSet);
    o.delete(m.code);
    if (checked) o.add(code);
    else o.delete(code);
    emit(new Set(aSet), o);
  };

  const macroWhole = (m: MacroAreaNode) => assignAll || aSet.has(m.code);
  const assignedSubs = (m: MacroAreaNode) => secs(m).filter((s) => aSet.has(s.code));
  const ownerSubsOf = (m: MacroAreaNode) => secs(m).filter((s) => assignAll || aSet.has(s.code));
  const inScope = (m: MacroAreaNode) => macroWhole(m) || assignedSubs(m).length > 0;

  const q = query.trim().toLowerCase();
  const visible = useMemo(
    () =>
      macroAreas.filter(
        (m) =>
          !q ||
          m.label.toLowerCase().includes(q) ||
          (m.sections ?? []).some((s) => s.title.toLowerCase().includes(q)),
      ),
    [macroAreas, q],
  );

  const assignedCount = macroAreas.filter(inScope).length;
  const ownerCount = macroAreas.filter((m) => oSet.has(m.code) || secs(m).some((s) => oSet.has(s.code))).length;
  const cols = assignAll ? 'grid-cols-[1fr_3.5rem] sm:grid-cols-[1fr_4.5rem]' : 'grid-cols-[1fr_3.5rem_3.5rem] sm:grid-cols-[1fr_4.5rem_4.5rem]';

  return (
    <div className="space-y-2">
      {/* ── Barra: riepilogo, ricerca, scorciatoie ─────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
          {assignAll ? 'Tutte le aree' : `${assignedCount} ${assignedCount === 1 ? 'area assegnata' : 'aree assegnate'}`}
        </span>
        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
          {ownerCount} {ownerCount === 1 ? 'area con owner' : 'aree con owner'}
        </span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cerca area o sotto-area…"
          className="ml-auto min-w-[10rem] flex-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs sm:max-w-[16rem]"
        />
      </div>
      <div className="flex flex-wrap gap-3 text-[11px] font-medium text-indigo-600">
        {!assignAll && (
          <>
            <button type="button" className="hover:underline disabled:opacity-40" disabled={disabled} onClick={() => setAllAssigned(true)}>
              Assegna tutte
            </button>
            <button type="button" className="hover:underline disabled:opacity-40" disabled={disabled} onClick={() => setAllAssigned(false)}>
              Rimuovi tutte
            </button>
          </>
        )}
        <button type="button" className="hover:underline" onClick={() => setExpanded(new Set(macroAreas.filter((m) => secs(m).length).map((m) => m.code)))}>
          Espandi sotto-aree
        </button>
        <button type="button" className="hover:underline" onClick={() => setExpanded(new Set())}>
          Comprimi
        </button>
      </div>

      {/* ── Lista unica ───────────────────────────────────────────────────── */}
      <div className="rounded-lg border border-slate-200 bg-white">
        <div className={`grid ${cols} items-center gap-2 border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500`}>
          <span>Area</span>
          {!assignAll && <span className="text-center">Assegnata</span>}
          <span className="text-center">Owner</span>
        </div>

        {visible.length === 0 && <div className="px-3 py-3 text-xs text-slate-400">Nessuna area trovata.</div>}

        {visible.map((m) => {
          const hasSubs = secs(m).length > 0;
          const whole = macroWhole(m);
          const isOpen = expanded.has(m.code) || (!!q && hasSubs);
          const ownerSubs = ownerSubsOf(m);
          const subsAssigned = assignedSubs(m).length;
          const subsOwner = secs(m).filter((s) => oSet.has(s.code)).length;
          return (
            <div key={m.code} className="border-b border-slate-100 last:border-b-0">
              <div className={`grid ${cols} items-center gap-2 px-3 py-2 ${inScope(m) ? '' : 'bg-slate-50/40'}`}>
                <div className="flex min-w-0 items-center gap-1.5">
                  {hasSubs ? (
                    <button
                      type="button"
                      aria-label={isOpen ? 'Nascondi sotto-aree' : 'Mostra sotto-aree'}
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-100"
                      onClick={() => toggleExpand(m.code)}
                    >
                      {isOpen ? '▾' : '▸'}
                    </button>
                  ) : (
                    <span className="w-5 shrink-0" />
                  )}
                  <span className={`sm:truncate text-sm ${inScope(m) ? 'font-medium text-slate-800' : 'text-slate-600'}`} title={m.label}>
                    {m.label}
                  </span>
                  {hasSubs && !whole && subsAssigned > 0 && (
                    <span className="shrink-0 rounded bg-amber-50 px-1.5 text-[10px] font-medium text-amber-700">
                      {subsAssigned}/{secs(m).length} sotto-aree
                    </span>
                  )}
                  {hasSubs && subsOwner > 0 && (
                    <span className="shrink-0 rounded bg-emerald-50 px-1.5 text-[10px] font-medium text-emerald-700">
                      {subsOwner} owner sotto-aree
                    </span>
                  )}
                </div>

                {!assignAll && (
                  <Cell
                    disabled={disabled}
                    checked={aSet.has(m.code)}
                    onChange={(v) => toggleMacroAssign(m, v)}
                    label={`Assegna ${m.label}`}
                    title="Assegna l'area intera"
                  />
                )}
                {whole ? (
                  <Cell
                    disabled={disabled}
                    checked={oSet.has(m.code)}
                    onChange={(v) => toggleMacroOwner(m, v)}
                    label={`Owner di ${m.label}`}
                    title="Owner dell'area intera"
                  />
                ) : (
                  <div className="text-center text-[10px] text-slate-300">{inScope(m) ? 'per sotto-area' : '—'}</div>
                )}
              </div>

              {hasSubs && isOpen && (
                <div className="space-y-0.5 bg-slate-50/60 pb-2">
                  {whole && !assignAll && (
                    <div className="px-3 pl-10 pb-1 text-[10px] text-slate-400">
                      Tutta l'area è assegnata: togli la spunta all'area per scegliere singole sotto-aree.
                    </div>
                  )}
                  {secs(m)
                    .filter((s) => !q || s.title.toLowerCase().includes(q) || m.label.toLowerCase().includes(q))
                    .map((s) => {
                      const canOwn = ownerSubs.some((x) => x.code === s.code);
                      return (
                        <div key={s.code} className={`grid ${cols} items-center gap-2 px-3 py-1 pl-10`}>
                          <span className={`sm:truncate text-xs ${whole || aSet.has(s.code) ? 'text-slate-700' : 'text-slate-500'}`} title={s.title}>
                            {s.title}
                          </span>
                          {!assignAll && (
                            <Cell
                              checked={aSet.has(s.code)}
                              disabled={disabled || whole}
                              onChange={(v) => toggleSubAssign(m, s.code, v)}
                              label={`Assegna ${s.title}`}
                            />
                          )}
                          {canOwn ? (
                            <Cell
                              checked={oSet.has(s.code)}
                              disabled={disabled || oSet.has(m.code)}
                              onChange={(v) => toggleSubOwner(m, s.code, v)}
                              label={`Owner di ${s.title}`}
                            />
                          ) : (
                            <div className="text-center text-[10px] text-slate-300">—</div>
                          )}
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
