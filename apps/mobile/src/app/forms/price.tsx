import { useState } from 'react';
import { Stack } from 'expo-router';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { parseDecimal, uuidv7 } from '@farm/shared';
import { Button, Card, ErrorText, Muted, Screen, Segmented } from '../../components/ui';
import { FMoney, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useApi } from '../../lib/queries';
import { today } from '../../lib/config';
import { cents, zDate, zMoney } from '../../lib/schemas';
import { lkr } from '../../lib/format';

const schema = z.object({ date: zDate, market: zMoney, yieldPct: z.string().optional(), notes: z.string().optional() });

/** Daily market price → selling rate via the owner's (versioned, configurable) pricing rule. */
export default function PriceForm() {
  const [product, setProduct] = useState<'live_chicken' | 'dressed_chicken'>('live_chicken');
  const [basis, setBasis] = useState<'live_weight' | 'dressed_weight'>('live_weight');
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { date: today() } });
  const v = useWatch({ control });
  let m = 0, y: number | null = null;
  try { m = cents(v.market); y = v.yieldPct ? parseDecimal(v.yieldPct, 2) : null; } catch { /* typing */ }
  const preview = useApi<{ formula: string; ruleConfirmed: boolean; rateCents: number }>(m ? `/v1/prices/preview?productType=${product}&date=${v.date}&marketPriceCents=${m}${y ? `&yieldBp=${y}` : ''}` : null);
  const cmd = useCommand('price.daily.set', { successMessage: (r) => `Rate ${lkr(r.calculatedRateCents)} (${r.formula})` });
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Daily price' }} />
      <Segmented value={product} onChange={setProduct} options={[{ value: 'live_chicken', label: 'Live chicken' }, { value: 'dressed_chicken', label: 'Dressed chicken' }]} />
      <Segmented value={basis} onChange={setBasis} options={[{ value: 'live_weight', label: 'Market price is per live kg' }, { value: 'dressed_weight', label: 'per dressed kg' }]} />
      <FText control={control} name="date" label="Date" />
      <FMoney control={control} name="market" label="Market price per kg (LKR)" />
      <FText control={control} name="yieldPct" label="Yield % (e.g. 72.5)" keyboardType="decimal-pad" />
      <Card title="Calculated rate — review before use">
        {preview.data ? (
          <>
            <Muted>{`Formula: ${preview.data.formula}${preview.data.ruleConfirmed ? '' : ' (NOT yet confirmed by owner)'}`}</Muted>
            <Muted>{`Rate: ${lkr(preview.data.rateCents)} per kg`}</Muted>
          </>
        ) : preview.error ? <ErrorText>{(preview.error as Error).message}</ErrorText> : <Muted>Enter the market price.</Muted>}
      </Card>
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Save today's price"
        busy={cmd.busy}
        onPress={handleSubmit((x) =>
          cmd.submit({ id: uuidv7(), date: x.date, productType: product, marketPriceCents: cents(x.market), priceUnit: 'per_kg', priceBasis: basis, yieldBp: y, notes: x.notes }),
        )}
      />
    </Screen>
  );
}
