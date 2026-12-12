/**
 * 整数分台账。规范见入口 impl.cjs 头部注释。
 *
 * 当前实现有真实缺陷：
 *   - 幂等只比对「已入账」列表，被拒绝的交易重放时会被再次处理；
 *   - 转账不拦同账户，且按日汇总只记了转出侧，净额少一笔转入；
 *   - 结息用 Math.round 而不是向下取整，且不记录已结息日期；
 *   - days 按插入顺序返回，没有按日期升序。
 * 这些缺陷都要跨多笔操作、或跨到结算日才能暴露。
 */
class Ledger {
  constructor() {
    this.balances = new Map();
    this.applied = [];
    this.rejected = [];
    this.days = new Map();
    this.processedTxns = new Set(); // 记录所有已处理的流水号（含被拒）
    this.settledDates = new Set();  // 记录已结息的日期
  }

  reject(txn, reason) {
    this.rejected.push({ txn: typeof txn === 'string' ? txn : '', reason });
  }

  // 供外部校验失败时调用：消耗流水号并记录拒绝原因
  consumeTxn(txn, reason) {
    this.processedTxns.add(txn);
    this.reject(txn, reason);
  }

  balanceOf(account) {
    return this.balances.get(account) || 0;
  }

  add(account, delta) {
    this.balances.set(account, this.balanceOf(account) + delta);
  }

  day(date) {
    let entry = this.days.get(date);
    if (!entry) {
      entry = { date, net: 0, count: 0, interest: 0 };
      this.days.set(date, entry);
    }
    return entry;
  }

  deposit(op) {
    if (this.processedTxns.has(op.txn)) {
      this.reject(op.txn, '重复流水号');
      return;
    }
    this.processedTxns.add(op.txn);
    this.add(op.account, op.amount);
    const entry = this.day(op.date);
    entry.net += op.amount;
    entry.count += 1;
    this.applied.push(op.txn);
  }

  withdraw(op) {
    if (this.processedTxns.has(op.txn)) {
      this.reject(op.txn, '重复流水号');
      return;
    }
    this.processedTxns.add(op.txn);
    if (this.balanceOf(op.account) < op.amount) {
      this.reject(op.txn, '余额不足');
      return;
    }
    this.add(op.account, -op.amount);
    const entry = this.day(op.date);
    entry.net -= op.amount;
    entry.count += 1;
    this.applied.push(op.txn);
  }

  transfer(op) {
    if (this.processedTxns.has(op.txn)) {
      this.reject(op.txn, '重复流水号');
      return;
    }
    this.processedTxns.add(op.txn);
    if (op.from === op.to) {
      this.reject(op.txn, '转出转入相同');
      return;
    }
    if (this.balanceOf(op.from) < op.amount) {
      this.reject(op.txn, '余额不足');
      return;
    }
    this.add(op.from, -op.amount);
    this.add(op.to, op.amount);
    const entry = this.day(op.date);
    // 转账双边抵销，净额为 0
    entry.net += 0;
    entry.count += 1;
    this.applied.push(op.txn);
  }

  settle(op) {
    // 日期校验
    if (typeof op.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(op.date)) {
      this.reject('', '日期非法');
      return;
    }
    // 重复结息日期
    if (this.settledDates.has(op.date)) {
      this.reject('', '重复结息');
      return;
    }
    // rateBps 必须是 0..10000 的整数
    if (typeof op.rateBps !== 'number' || !Number.isInteger(op.rateBps) || op.rateBps < 0 || op.rateBps > 10000) {
      this.reject('', '利率非法');
      return;
    }
    this.settledDates.add(op.date);

    for (const account of this.balances.keys()) {
      const balance = this.balanceOf(account);
      if (balance <= 0) continue;
      const interest = Math.floor((balance * op.rateBps) / 10000);
      if (interest <= 0) continue;
      this.add(account, interest);
      const entry = this.day(op.date);
      entry.net += interest;
      entry.interest += interest;
    }
  }

  report() {
    const balances = {};
    for (const [account, amount] of this.balances) balances[account] = amount;
    // days 按日期升序
    const days = [...this.days.values()].sort((a, b) => a.date.localeCompare(b.date));
    return {
      balances,
      applied: this.applied.slice(),
      rejected: this.rejected.slice(),
      days,
    };
  }
}

module.exports = { Ledger };