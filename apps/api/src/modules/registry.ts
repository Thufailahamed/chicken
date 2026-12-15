import type { CommandInput, CommandName } from '@farm/shared';
import type { CommandContext } from '../engine/context';
import { integrationCreate, integrationUpdate, partyCreate, partyUpdate, rolePermissionsSet, settingsUpdate, userCreate, userUpdate } from './admin';
import {
  commissionAdjust, commissionAgentCreate, commissionAgentUpdate, commissionPay, commissionRecord, commissionRuleCreate, commissionRuleUpdate,
} from './commissions';
import { expenseCategoryCreate, expenseCreate, recurringCreate, recurringPost, recurringUpdate, salaryAccrue, workerCreate, workerUpdate } from './expenses';
import { itemCreate, itemUpdate, stockAdjust, stockConsume, stockTransfer } from './inventory';
import { bankReconcile, moneyAccountCreate, moneyTransfer, ownerCapital } from './money';
import {
  batchAllocate, batchComplete, batchUpdate, birdsTransfer, cageCreate, cageMaintenance, cageUpdate,
  feedRecord, mortalityRecord, processingRecord,
} from './poultry';
import { dailyPriceSet, pricingVersionCreate } from './pricing';
import { purchaseCreate } from './purchases';
import { transactionReverse } from './reversal';
import { saleCreate } from './sales';
import { chequeStatus, settlementCreate } from './settlements';

type Handlers = { [N in CommandName]: (ctx: CommandContext, input: CommandInput<N>) => Promise<unknown> };

export const handlers: Handlers = {
  'party.create': partyCreate,
  'party.update': partyUpdate,
  'cage.create': cageCreate,
  'cage.update': cageUpdate,
  'cage.maintenance': cageMaintenance,
  'purchase.create': purchaseCreate,
  'sale.create': saleCreate,
  'settlement.create': settlementCreate,
  'cheque.status': chequeStatus,
  'batch.allocate': batchAllocate,
  'birds.transfer': birdsTransfer,
  'batch.update': batchUpdate,
  'batch.complete': batchComplete,
  'mortality.record': mortalityRecord,
  'feed.record': feedRecord,
  'processing.record': processingRecord,
  'pricing.version.create': pricingVersionCreate,
  'price.daily.set': dailyPriceSet,
  'inventory.item.create': itemCreate,
  'inventory.item.update': itemUpdate,
  'stock.consume': stockConsume,
  'stock.transfer': stockTransfer,
  'stock.adjust': stockAdjust,
  'expense.create': expenseCreate,
  'expense.category.create': expenseCategoryCreate,
  'recurring.create': recurringCreate,
  'worker.create': workerCreate,
  'worker.update': workerUpdate,
  'salary.accrue': salaryAccrue,
  'money.account.create': moneyAccountCreate,
  'money.transfer': moneyTransfer,
  'owner.capital': ownerCapital,
  'bank.reconcile': bankReconcile,
  'transaction.reverse': transactionReverse,
  'settings.update': settingsUpdate,
  'user.create': userCreate,
  'role.permissions.set': rolePermissionsSet,
  'user.update': userUpdate,
  'recurring.post': recurringPost,
  'recurring.update': recurringUpdate,
  'integration.create': integrationCreate,
  'integration.update': integrationUpdate,
  'commission.agent.create': commissionAgentCreate,
  'commission.agent.update': commissionAgentUpdate,
  'commission.rule.create': commissionRuleCreate,
  'commission.rule.update': commissionRuleUpdate,
  'commission.record': commissionRecord,
  'commission.pay': commissionPay,
  'commission.adjust': commissionAdjust,
};
