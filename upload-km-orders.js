(() => {
  const text = value => String(value ?? '').trim();
  const normalizeHeader = value => text(value).toLowerCase().replace(/[\s_]/g, '');
  const toAsin = value => text(value).toUpperCase();
  const isAsin = value => /^[A-Z0-9]{10}$/.test(value);

  function readSheet(workbook, sheetName, fields) {
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
      header: 1,
      defval: null
    });
    const [header = [], ...body] = rows;
    const names = header.map(normalizeHeader);
    const columns = Object.fromEntries(
      Object.entries(fields).map(([field, aliases]) => [
        field,
        aliases.map(normalizeHeader).map(alias => names.indexOf(alias)).find(index => index >= 0) ?? -1
      ])
    );
    return { columns, body };
  }

  function readKmMapping(workbook) {
    const name = workbook.SheetNames.find(sheet => text(sheet) === '全维度1')
      ?? workbook.SheetNames.find(sheet => sheet.includes('全维度1') && !sheet.includes('过滤条件'));
    if (!name) throw new Error('KM 表缺少「全维度1」工作表。');

    const { columns, body } = readSheet(workbook, name, {
      sku: ['平台SKU'],
      asin: ['子Asin']
    });
    if (columns.sku < 0 || columns.asin < 0) {
      throw new Error('KM 表需要「平台SKU」和「子Asin」列。');
    }

    const bySku = new Map();
    const asins = new Set();
    for (const row of body) {
      const sku = text(row[columns.sku]);
      const asin = toAsin(row[columns.asin]);
      if (!sku || !isAsin(asin)) continue;
      if (!bySku.has(sku)) bySku.set(sku, new Set());
      bySku.get(sku).add(asin);
      asins.add(asin);
    }
    if (!bySku.size) throw new Error('KM 表中没有有效的平台 SKU 与子 ASIN 对应记录。');
    return { bySku, asins };
  }

  function readOrderLines(workbook) {
    const fields = {
      order: ['订单号', 'Amazon Order ID', 'Order ID'],
      sku: ['MSKU', '平台SKU', 'Seller SKU'],
      asin: ['ASIN', '子Asin'],
      shop: ['店铺']
    };
    for (const name of workbook.SheetNames) {
      const { columns, body } = readSheet(workbook, name, fields);
      if (columns.order < 0 || (columns.sku < 0 && columns.asin < 0)) continue;
      return body
        .map(row => Object.fromEntries(
          Object.entries(columns).map(([field, column]) => [field, text(row[column])])
        ))
        .filter(row => row.order || row.sku || row.asin);
    }
    throw new Error('订单表需要「订单号」，并包含「MSKU」「平台SKU」或「ASIN」列。');
  }

  function summarizeOrders(lines, { bySku, asins }) {
    const counts = { matchedSku: 0, matchedAsin: 0, unmatched: 0, conflicts: 0, missingOrder: 0 };
    const orders = new Map();

    for (const line of lines) {
      if (!line.order) {
        counts.missingOrder++;
        continue;
      }

      const candidates = bySku.get(line.sku);
      const orderAsin = toAsin(line.asin);
      let asin;
      if (candidates) {
        if (candidates.size !== 1 || (orderAsin && !candidates.has(orderAsin))) {
          counts.conflicts++;
          continue;
        }
        [asin] = candidates;
        counts.matchedSku++;
      } else if (asins.has(orderAsin)) {
        asin = orderAsin;
        counts.matchedAsin++;
      } else {
        counts.unmatched++;
        continue;
      }

      const key = JSON.stringify([line.shop, line.order]);
      if (!orders.has(key)) orders.set(key, new Set());
      orders.get(key).add(asin);
    }

    return {
      ...counts,
      kmOrders: orders.size,
      associatedOrders: [...orders.values()].filter(items => items.size >= 2).length
    };
  }

  const byId = id => document.getElementById(id);
  const orderFile = byId('km-order-file');
  const result = byId('km-order-result');
  let request = 0;

  function resetResult() {
    request++;
    result.textContent = '';
  }

  document.addEventListener('change', event => {
    if (event.target === orderFile || event.target.id === 'file-rates') resetResult();
  });
  byId('modules').addEventListener('click', event => {
    if (event.target.closest('[data-clear="rates"]')) resetResult();
  });

  byId('km-order-preview').addEventListener('click', async () => {
    const currentRequest = ++request;
    const kmInput = byId('file-rates')?.files[0];
    const orderInput = orderFile.files[0];
    if (!kmInput || !orderInput) {
      result.textContent = '请选择 2B 的 KM 内部表和订单明细。';
      return;
    }

    result.textContent = '正在核对平台 SKU 和子 ASIN…';
    try {
      const [kmBuffer, orderBuffer] = await Promise.all([
        kmInput.arrayBuffer(),
        orderInput.arrayBuffer()
      ]);
      if (currentRequest !== request) return;
      const mapping = readKmMapping(XLSX.read(kmBuffer, { raw: true }));
      const lines = readOrderLines(XLSX.read(orderBuffer, { raw: true }));
      if (!lines.length) throw new Error('订单表没有商品明细。');
      const stats = summarizeOrders(lines, mapping);
      const rate = stats.kmOrders ? (stats.associatedOrders / stats.kmOrders * 100).toFixed(2) + '%' : '暂无结果';
      result.textContent =
        `订单明细 ${lines.length} 行 · SKU 匹配 ${stats.matchedSku} 行 · ASIN 匹配 ${stats.matchedAsin} 行 · ` +
        `未匹配 ${stats.unmatched} 行 · 冲突 ${stats.conflicts} 行 · 缺少订单号 ${stats.missingOrder} 行。\n` +
        `已匹配订单的 KM 同品牌关联购买率为 ${rate}（${stats.associatedOrders} / ${stats.kmOrders} 笔）。`;
    } catch (error) {
      if (currentRequest === request) result.textContent = error.message || '无法读取文件。';
    }
  });
})();
