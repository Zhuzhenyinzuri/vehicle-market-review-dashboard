(() => {
  const table = 'fbt_bundle_data';
  const monthlyRecord = '月度FBT实际';
  const targetRecord = 'FBT年度目标';
  const coverageMetric = 'coverage_rate';
  const purchaseMetric = 'association_rate';
  const byId = id => document.getElementById(id);
  const text = value => String(value ?? '').trim();
  const asin = value => text(value).toUpperCase();
  const isAsin = value => /^[A-Z0-9]{10}$/.test(value);
  const rateText = rate => (rate * 100).toFixed(2) + '%';

  async function vehicleId(db, name) {
    const { data, error } = await db.from('vehicle_models').select('id').eq('name', name).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('所选车型尚未配置，无法读取或保存 FBT 数据。');
    return data.id;
  }

  function addKmAsins(asins, rows) {
    for (const row of rows) {
      const id = asin(row.asin);
      if (text(row.brand).toUpperCase() === 'KEMIMOTO' && isAsin(id)) asins.add(id);
    }
  }

  async function marketAsins(db, scope) {
    const asins = new Set();
    if (scope.marketFile) {
      const workbook = XLSX.read(await scope.marketFile.arrayBuffer(), { raw: true });
      addKmAsins(asins, window.parseMarketWorkbook(workbook, scope.month).rows);
    } else {
      const id = await vehicleId(db, scope.vehicle);
      const pageSize = 1000;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await db.from('market_data').select('asin,brand')
          .eq('vehicle_id', id).eq('data_month', scope.month + '-01').ilike('brand', '%kemimoto%')
          .order('id').range(offset, offset + pageSize - 1);
        if (error) throw error;
        addKmAsins(asins, data);
        if (data.length < pageSize) break;
      }
    }
    if (!asins.size) throw new Error('所选车型和月份没有 KEMIMOTO ASIN。请在第 1 项选择对应的市场数据表。');
    return asins;
  }

  function readCoverage(workbook, kmAsins) {
    const normalize = value => text(value).replace(/[\s_]/g, '').toLowerCase();
    for (const name of workbook.SheetNames) {
      const [header = [], ...rows] = XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: '' });
      const names = header.map(normalize);
      const column = (...aliases) => aliases.map(normalize).map(key => names.indexOf(key)).find(index => index >= 0) ?? -1;
      const mainColumn = column('查询 ASIN', '主 ASIN');
      const relatedColumn = column('Frequently bought together ASIN', '关联 ASIN');
      const statusColumn = column('采集状态');
      if (mainColumn < 0 || relatedColumn < 0) continue;

      const checked = new Set();
      const covered = new Set();
      for (const row of rows) {
        const main = asin(row[mainColumn]);
        if (!kmAsins.has(main)) continue;
        const status = text(row[statusColumn]);
        if (/^未找到/i.test(status)) {
          checked.add(main);
          continue;
        }
        if (status && !/^(成功|success)$/i.test(status)) continue;
        const related = text(row[relatedColumn]).split(/[,，;；\s]+/).map(asin);
        if (!status && !text(row[relatedColumn])) continue;
        checked.add(main);
        if (related.some(id => isAsin(id) && id !== main)) covered.add(main);
      }
      if (!checked.size) throw new Error('未找到可核实的 KEMIMOTO ASIN 采集记录，请核对第 1 项和采集表的范围。');

      const total = kmAsins.size;
      const unchecked = total - checked.size;
      const rate = covered.size / total;
      const notes = `已确认覆盖 ${covered.size} / ${total} 个 KEMIMOTO ASIN，已采集 ${checked.size} 个，未核实 ${unchecked} 个${unchecked ? '。该结果为已确认的覆盖率下限' : ''}。`;
      return {
        row: { metric_type: coverageMetric, purchase_rate: rate, main_order_count: total, related_item_count: covered.size, has_fbt: checked.size > 0, has_valid_related: covered.size > 0, notes },
        message: `FBT 关联覆盖率${unchecked ? '下限' : ''} ${rateText(rate)}。\n${notes}`
      };
    }
    throw new Error('FBT 采集表需要「查询 ASIN」和「Frequently bought together ASIN」列。');
  }

  async function previewCoverage(db, scope, file) {
    const [buffer, asins] = await Promise.all([file.arrayBuffer(), marketAsins(db, scope)]);
    return readCoverage(XLSX.read(buffer, { raw: true }), asins);
  }

  async function previewPurchase(scope, file) {
    if (!scope.kmFile) throw new Error('请先在 2B 选择 KM 内部表。');
    const stats = await window.previewKmOrders(scope.kmFile, file, scope.month);
    const monthly = (stats.months || []).filter(row => row.month && row.kmOrders);
    if (!monthly.length) {
      const notes = `订单明细 ${stats.totalLines} 行，SKU 匹配 ${stats.matchedSku} 行，ASIN 匹配 ${stats.matchedAsin} 行，未匹配 ${stats.unmatched} 行，冲突 ${stats.conflicts} 行，缺少订单号 ${stats.missingOrder} 行。`;
      return { message: `暂无匹配的 KM 订单。\n${notes}` };
    }
    const rows = monthly.map(month => {
      const rate = month.associatedOrders / month.kmOrders;
      const notes = `${month.month}：订单明细 ${month.totalLines} 行，SKU 匹配 ${month.matchedSku} 行，ASIN 匹配 ${month.matchedAsin} 行，未匹配 ${month.unmatched} 行，冲突 ${month.conflicts} 行，缺少订单号 ${month.missingOrder} 行。`;
      return {
        metric_type: purchaseMetric,
        data_month: month.month + '-01',
        purchase_count: month.associatedOrders,
        main_order_count: month.kmOrders,
        purchase_rate: rate,
        notes
      };
    });
    const detail = monthly.map(month => `${month.month}：${rateText(month.associatedOrders / month.kmOrders)}（${month.associatedOrders} / ${month.kmOrders} 笔）`).join('\n');
    return {
      row: rows,
      message: `已按订购日期自动拆分 ${rows.length} 个月的 KM 订单，合计 ${stats.totalLines} 行。\n${detail}\n提交后将分别写入对应月份。`
    };
  }

  function mountTargets(db, vehicle, month) {
    const form = byId('fbt-target-form');
    const year = byId('fbt-target-year');
    const coverage = byId('fbt-target-coverage');
    const purchase = byId('fbt-target-purchase');
    const result = byId('fbt-target-result');
    const save = form.querySelector('button');
    year.value = month.value.slice(0, 4);
    let request = 0;
    let saving = false;

    const selection = () => form.elements['fbt-target-year'].validity.valid && vehicle.value
      ? { model: vehicle.value, date: year.value + '-01-01' }
      : null;

    async function loadTargets() {
      const loadId = ++request;
      const selected = selection();
      coverage.value = purchase.value = '';
      coverage.disabled = purchase.disabled = save.disabled = true;
      result.textContent = selected ? '正在读取年度目标…' : '请选择车型和目标年份。';
      if (!selected) return;
      try {
        const id = await vehicleId(db, selected.model);
        const { data, error } = await db.from(table).select('metric_type,purchase_rate,created_at')
          .eq('vehicle_id', id).eq('data_month', selected.date).eq('record_type', targetRecord)
          .in('metric_type', [coverageMetric, purchaseMetric])
          .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(2);
        if (loadId !== request) return;
        if (error) throw error;
        // Both targets are inserted in one statement and share the same database timestamp.
        for (const row of data.filter(row => row.created_at === data[0]?.created_at)) {
          const input = row.metric_type === coverageMetric ? coverage : purchase;
          input.value = rateText(Number(row.purchase_rate)).slice(0, -1);
        }
        coverage.disabled = purchase.disabled = save.disabled = saving;
        result.textContent = data.length ? '已读取该车型和年份的年度目标。' : '该车型和年份尚未设置年度目标。';
      } catch (error) {
        if (loadId === request) result.textContent = error.message || '读取年度目标失败。';
      }
    }

    form.addEventListener('submit', async event => {
      event.preventDefault();
      const selected = selection();
      if (!selected || saving || !form.reportValidity()) return;
      const loadId = request;
      const targets = [
        { metric_type: coverageMetric, purchase_rate: coverage.valueAsNumber / 100 },
        { metric_type: purchaseMetric, purchase_rate: purchase.valueAsNumber / 100 }
      ];
      saving = true;
      coverage.disabled = purchase.disabled = save.disabled = true;
      result.textContent = '正在保存两项年度目标…';
      try {
        const { data, error: authError } = await db.auth.getUser();
        if (authError) throw authError;
        if (!data.user) throw new Error('请先登录。');
        const id = await vehicleId(db, selected.model);
        const { error } = await db.from(table).insert(targets.map(target => ({
          ...target,
          vehicle_id: id,
          data_month: selected.date,
          record_type: targetRecord,
          submitted_by: data.user.email
        })));
        if (error) throw error;
        if (loadId === request) result.textContent = '两项年度目标已保存。';
      } catch (error) {
        if (loadId === request) result.textContent = error.message || '保存年度目标失败。';
      } finally {
        saving = false;
        if (loadId === request) coverage.disabled = purchase.disabled = save.disabled = false;
        else void loadTargets();
      }
    });

    vehicle.addEventListener('change', loadTargets);
    year.addEventListener('change', loadTargets);
    void loadTargets();
  }

  window.fbtUpload = {
    mount(db) {
      const vehicle = byId('vehicle');
      const month = byId('month');
      const marketFile = byId('file-market');
      const kmFile = byId('file-rates');
      const scope = () => ({
        vehicle: vehicle.value,
        month: month.value,
        marketFile: marketFile.files[0],
        kmFile: kmFile.files[0]
      });

      function bindCard(prefix, title, dependency, preview) {
        const input = byId(prefix + '-file');
        const result = byId(prefix + '-result');
        let cache;
        let request = 0;
        const invalidate = () => {
          cache = null;
          request++;
          result.textContent = '';
        };
        input.addEventListener('change', invalidate);
        dependency.addEventListener('change', invalidate);
        vehicle.addEventListener('change', invalidate);
        month.addEventListener('change', invalidate);
        byId('modules').querySelector(`[data-clear="${dependency.id.slice(5)}"]`).addEventListener('click', invalidate);
        byId(prefix + '-clear').addEventListener('click', () => {
          input.value = '';
          invalidate();
        });
        byId(prefix + '-preview').addEventListener('click', async () => {
          invalidate();
          const current = request;
          try {
            const selected = scope();
            if (!selected.vehicle || !selected.month) throw new Error('请先选择车型和数据月份。');
            if (!input.files[0]) throw new Error('请先选择数据文件。');
            result.textContent = '正在计算…';
            const { row, message } = await preview(selected, input.files[0]);
            if (current !== request) return;
            cache = row;
            result.textContent = message;
          } catch (error) {
            if (current === request) result.textContent = error.message || '无法读取文件。';
          }
        });
        return {
          pending() {
            if (!input.files[0]) return null;
            if (!cache) throw new Error(`请先完成 ${title} 的预览，或清除该文件。`);
            return cache;
          },
          saved(row) {
            if (row !== cache) return;
            result.textContent += '\n已提交。';
            input.value = '';
            cache = null;
          }
        };
      }

      const coverage = bindCard('fbt-coverage', '6A', marketFile,
        (selected, file) => previewCoverage(db, selected, file));
      const purchase = bindCard('km-order', '6B', kmFile, previewPurchase);
      mountTargets(db, vehicle, month);
      this.pendingRows = () => {
        const coverageRow = coverage.pending();
        const purchaseRows = purchase.pending();
        return [
          ...(coverageRow ? [coverageRow] : []),
          ...(Array.isArray(purchaseRows) ? purchaseRows : purchaseRows ? [purchaseRows] : [])
        ];
      };
      this.saveMonthly = async (rows, { vehicleId: id, ym, user }) => {
        const payload = rows.map(row => ({
          ...row,
          vehicle_id: id,
          data_month: row.data_month || ym,
          record_type: monthlyRecord,
          submitted_by: user.email
        }));
        const { error } = await db.from(table).insert(payload);
        if (error) throw error;
        const coverageRow = rows.find(row => row.metric_type === coverageMetric);
        const purchaseRows = rows.filter(row => row.metric_type === purchaseMetric);
        if (coverageRow) coverage.saved(coverageRow);
        if (purchaseRows.length) purchase.saved(purchase.pending());
      };
    }
  };
})();

