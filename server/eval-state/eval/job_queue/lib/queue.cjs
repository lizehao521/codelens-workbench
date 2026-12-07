/**
 * 有状态队列。规范见入口 impl.cjs 头部注释。
 *
 * 当前实现有三处真实缺陷：add 不做去重、同优先级时后入先出（LIFO）、
 * cancel 是空实现。这些缺陷只有跨多个操作才能暴露出来。
 */
class JobQueue {
  constructor() {
    this.items = [];
    this.done = [];
  }

  add(id, priority) {
    // id must be non-empty string
    if (typeof id !== 'string' || id === '') return;
    const p = Number.isInteger(priority) ? priority : 0;

    // Check if id already exists in queue
    const existingIndex = this.items.findIndex(item => item.id === id);
    if (existingIndex !== -1) {
      // Update priority, keep original position
      this.items[existingIndex].priority = p;
      return;
    }

    this.items.push({ id, priority: p });
  }

  run() {
    if (this.items.length === 0) return;
    let best = 0;
    for (let i = 1; i < this.items.length; i += 1) {
      // Use > instead of >= to maintain FIFO for same priority
      if (this.items[i].priority > this.items[best].priority) best = i;
    }
    this.done.push(this.items[best].id);
    this.items.splice(best, 1);
  }

  cancel(id) {
    if (typeof id !== 'string') return;
    const index = this.items.findIndex(item => item.id === id);
    if (index !== -1) {
      this.items.splice(index, 1);
    }
  }

  snapshot() {
    // Return items in execution order (already sorted by priority desc, then FIFO)
    return this.items
      .slice()
      .sort((a, b) => b.priority - a.priority)
      .map((it) => ({ id: it.id, priority: it.priority }));
  }
}

module.exports = { JobQueue };