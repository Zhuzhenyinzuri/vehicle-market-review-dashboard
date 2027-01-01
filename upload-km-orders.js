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
      shop: ['店铺'],
      date: ['订购日期', '订单日期', 'Order Date', 'Purchase Date', 'purchase-date']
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

  function monthOf(value) {
    const match = text(value).match(/(20\d{2})\s*[-/.年]\s*(\d{1,2})/);
    return match ? `${match[1]}-${String(match[2]).padStart(2, '0')}` : '';
  }

  function summarizeOrders(lines, { bySku, asins }, fallbackMonth = '') {
    const totals = { matchedSku: 0, matchedAsin: 0, unmatched: 0, conflicts: 0, missingOrder: 0 };
    const buckets = new Map();
    const getBucket = month => {
      const key = month || fallbackMonth || 'unknown';
      if (!buckets.has(key)) buckets.set(key, {
        month: key,
        totalLines: 0,
        matchedSku: 0,
        matchedAsin: 0,
        unmatched: 0,
        conflicts: 0,
        missingOrder: 0,
        orders: new Map()
      });
      return buckets.get(key);
    };

    for (const line of lines) {
      const bucket = getBucket(monthOf(line.date));
      bucket.totalLines++;
      if (!line.order) {
        bucket.missingOrder++;
        totals.missingOrder++;
        continue;
      }

      const candidates = bySku.get(line.sku);
      const orderAsin = toAsin(line.asin);
      let asin;
      if (candidates) {
        if (candidates.size !== 1 || (orderAsin && !candidates.has(orderAsin))) {
          bucket.conflicts++;
          totals.conflicts++;
          continue;
        }
        [asin] = candidates;
        bucket.matchedSku++;
        totals.matchedSku++;
      } else if (asins.has(orderAsin)) {
        asin = orderAsin;
        bucket.matchedAsin++;
        totals.matchedAsin++;
      } else {
        bucket.unmatched++;
        totals.unmatched++;
        continue;
      }

      const key = JSON.stringify([line.shop, line.order]);
      if (!bucket.orders.has(key)) bucket.orders.set(key, new Set());
      bucket.orders.get(key).add(asin);
    }

    const months = [...buckets.values()].map(bucket => ({
      month: bucket.month === 'unknown' ? '' : bucket.month,
      totalLines: bucket.totalLines,
      matchedSku: bucket.matchedSku,
      matchedAsin: bucket.matchedAsin,
      unmatched: bucket.unmatched,
      conflicts: bucket.conflicts,
      missingOrder: bucket.missingOrder,
      kmOrders: bucket.orders.size,
      associatedOrders: [...bucket.orders.values()].filter(items => items.size >= 2).length
    })).sort((a, b) => a.month.localeCompare(b.month));

    return {
      ...totals,
      totalLines: lines.length,
      kmOrders: months.reduce((sum, month) => sum + month.kmOrders, 0),
      associatedOrders: months.reduce((sum, month) => sum + month.associatedOrders, 0),
      months
    };
  }

  window.mapComplaintAsins = async function (rows, kmFile) {
    const counts = { original: 0, matched: 0, unmatched: 0, ambiguous: 0, missingSku: 0 };
    const needsAsin = [];
    for (const row of rows) {
      row.asin = [row.ASIN, row['子Asin'], row['子ASIN'], row.asin].map(toAsin).find(isAsin) ?? null;
      if (row.asin) counts.original++;
      else needsAsin.push(row);
    }
    if (!needsAsin.length) return `原表 ASIN ${counts.original} 行`;
    if (!kmFile) return `原表 ASIN ${counts.original} 行 · 未填写 ${needsAsin.length} 行，可在 2B 选择 KM 内部表后重新预览`;

    const { bySku } = readKmMapping(XLSX.read(await kmFile.arrayBuffer(), { raw: true }));
    for (const row of needsAsin) {
      const sku = text(row['平台SKU']) || text(row.MSKU) || text(row['Seller SKU']) || text(row.SKU) || text(row.sku);
      const candidates = bySku.get(sku);
      if (!sku) counts.missingSku++;
      else if (!candidates) counts.unmatched++;
      else if (candidates.size !== 1) counts.ambiguous++;
      else {
        [row.asin] = candidates;
        counts.matched++;
      }
    }
    return `原表 ASIN ${counts.original} 行 · 2B 补齐 ${counts.matched} 行 · 未匹配 ${counts.unmatched} 行 · SKU 对应多个 ASIN ${counts.ambiguous} 行 · 缺少 SKU ${counts.missingSku} 行`;
  };

  window.previewKmOrders = async function (kmFile, orderFile, fallbackMonth = '') {
    const [kmBuffer, orderBuffer] = await Promise.all([
      kmFile.arrayBuffer(),
      orderFile.arrayBuffer()
    ]);
    const mapping = readKmMapping(XLSX.read(kmBuffer, { raw: true }));
    const lines = readOrderLines(XLSX.read(orderBuffer, { raw: true }));
    if (!lines.length) throw new Error('订单表没有商品明细。');
    return { ...summarizeOrders(lines, mapping, fallbackMonth), totalLines: lines.length };
  };
})();
