import { useEffect, useState } from 'react';
import type { HostPlayerInfo, Lineup, SettingField } from '../../../shared/types';
import { cx } from '../util';

/** Renders a game's settings schema as a form. Numbers commit on blur / Enter. */
export function SettingsForm({ schema, values, onChange }: { schema: SettingField[]; values: Record<string, unknown>; onChange: (patch: Record<string, unknown>) => void }) {
  const sections: { name: string; fields: SettingField[] }[] = [];
  for (const f of schema) {
    const name = f.section ?? 'Settings';
    let s = sections.find((x) => x.name === name);
    if (!s) sections.push((s = { name, fields: [] }));
    s.fields.push(f);
  }
  return (
    <div>
      {sections.map((s) => (
        <div key={s.name} className="settings-section">
          <h3>{s.name}</h3>
          {s.fields.map((f) => (
            <Field key={f.key} f={f} value={values[f.key]} onChange={(v) => onChange({ [f.key]: v })} />
          ))}
        </div>
      ))}
    </div>
  );
}

function Field({ f, value, onChange }: { f: SettingField; value: unknown; onChange: (v: unknown) => void }) {
  const label = (
    <div>
      <div>{f.label}</div>
      {f.help && <div className="help">{f.help}</div>}
    </div>
  );
  if (f.type === 'boolean') {
    return (
      <label className="field bool">
        {label}
        <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
      </label>
    );
  }
  if (f.type === 'select') {
    return (
      <label className="field wide">
        {label}
        <select value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {f.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <label className="field">
      {label}
      <NumberInput value={Number(value)} min={f.min} max={f.max} step={f.step} onCommit={onChange} />
    </label>
  );
}

function NumberInput({ value, min, max, step, onCommit }: { value: number; min?: number; max?: number; step?: number; onCommit: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Number(text);
    if (text.trim() === '' || !Number.isFinite(n)) return setText(String(value));
    if (n !== value) onCommit(n);
  };
  return (
    <input
      type="number"
      className="num"
      value={text}
      min={min}
      max={max}
      step={step ?? 'any'}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

export function LineupEditor({
  lineup,
  players,
  label,
  onMove,
  onReshuffle,
  onAddMissing,
}: {
  lineup: Lineup;
  players: HostPlayerInfo[];
  label: string;
  onMove: (pid: string, group: number) => void;
  onReshuffle: () => void;
  onAddMissing: () => void;
}) {
  const byId = Object.fromEntries(players.map((p) => [p.id, p]));
  const inLineup = new Set(lineup.groups.flat());
  const missing = players.filter((p) => !p.sittingOut && !inLineup.has(p.id));
  const offline = lineup.groups.flat().filter((id) => !byId[id]?.connected);
  return (
    <div className="stack">
      <div className="row">
        <b>
          {inLineup.size} players in {lineup.groups.length} {label.toLowerCase()}
          {lineup.groups.length === 1 ? '' : 's'}
        </b>
        <button className="small" onClick={onReshuffle} title="New random groups, avoiding repeat pairings">
          🔀 Reshuffle
        </button>
        {missing.length > 0 && (
          <button className="small primary" onClick={onAddMissing}>
            + Add {missing.length} new player{missing.length === 1 ? '' : 's'}
          </button>
        )}
        {offline.length > 0 && <span className="warn small">{offline.length} offline in lineup (they can rejoin any time)</span>}
      </div>
      <div className="lineup">
        {lineup.groups.map((g, gi) => (
          <div key={gi} className="grp">
            <div className="muted small" style={{ marginBottom: 4 }}>
              {label} {lineup.labels[gi]} · {g.length}
            </div>
            {g.map((pid) => (
              <div key={pid} className="chip">
                <span>
                  <span className={cx('dot', byId[pid]?.connected ? 'on' : 'off')} />
                  {byId[pid]?.name ?? '(removed)'}
                </span>
                <select value={gi} onChange={(e) => onMove(pid, Number(e.target.value))} title="Move player">
                  {lineup.groups.map((_, j) => (
                    <option key={j} value={j}>
                      → {lineup.labels[j]}
                    </option>
                  ))}
                  <option value={lineup.groups.length}>→ new</option>
                  <option value={-1}>✕ remove</option>
                </select>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
