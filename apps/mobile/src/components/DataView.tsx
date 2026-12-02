import { Text, View } from 'react-native';
import { formatDecimal, formatLkr } from '@farm/shared';
import { C, Card, Row } from './ui';

/** Formats a report value by its column-name suffix (money, grams, milli, basis points). */
export function fmt(key: string, v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') {
    if (/cents$/i.test(key) || /Cents$/.test(key)) return formatLkr(v, false);
    if (/_g$|G$/.test(key)) return `${formatDecimal(v, 3, 0)} kg`;
    if (/milli$/i.test(key)) return formatDecimal(v, 3, 0);
    if (/bp$/i.test(key)) return `${formatDecimal(v, 2)}%`;
    return String(v);
  }
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  return String(v);
}

const label = (k: string) => k.replace(/_cents$|Cents$/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');

export function Table({ rows, title }: { rows: Record<string, unknown>[]; title?: string }) {
  if (!rows.length) return <Card title={title}><Text style={{ color: C.muted }}>No data</Text></Card>;
  const keys = Object.keys(rows[0]!).filter((k) => !/(^id$|_id$|Id$)/.test(k));
  return (
    <Card title={title}>
      {rows.map((r, i) => {
        const [first, ...rest] = keys;
        const money = rest.find((k) => /cents$/i.test(k));
        return (
          <Row
            key={i}
            left={fmt(first!, r[first!])}
            sub={rest.filter((k) => k !== money).map((k) => `${label(k)}: ${fmt(k, r[k])}`).join(' · ')}
            right={money ? fmt(money, r[money]) : undefined}
          />
        );
      })}
    </Card>
  );
}

/** Renders any report JSON: scalar fields as a summary, arrays as tables, nested objects recursively. */
export function DataView({ data, title }: { data: unknown; title?: string }) {
  if (Array.isArray(data)) return <Table rows={data as Record<string, unknown>[]} title={title} />;
  if (!data || typeof data !== 'object') return null;
  const entries = Object.entries(data as Record<string, unknown>);
  const scalars = entries.filter(([, v]) => v === null || typeof v !== 'object');
  const nested = entries.filter(([, v]) => v !== null && typeof v === 'object');
  return (
    <View style={{ gap: 12 }}>
      {scalars.length ? (
        <Card title={title}>
          {scalars.map(([k, v]) => <Row key={k} left={label(k)} right={fmt(k, v)} />)}
        </Card>
      ) : null}
      {nested.map(([k, v]) => <DataView key={k} data={v} title={label(k)} />)}
    </View>
  );
}
