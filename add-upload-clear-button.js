import fs from 'fs';
for (const file of ['data-upload-final.html', 'data-upload-v9.html']) {
  let s = fs.readFileSync(file, 'utf8');
  s = s.replace(
    "<button data-preview=\"${k}\">预览</button>",
    "<button data-preview=\"${k}\">预览</button><button type=\"button\" data-clear=\"${k}\" style=\"background:#64748b\">清除</button>"
  );
  s = s.replace(
    "document.querySelectorAll('[data-preview]').forEach(b=>b.onclick=()=>preview(b.dataset.preview))",
    "document.querySelectorAll('[data-preview]').forEach(b=>b.onclick=()=>preview(b.dataset.preview));document.querySelectorAll('[data-clear]').forEach(b=>b.onclick=()=>{const k=b.dataset.clear;document.getElementById('file-'+k).value='';delete files[k];delete previews[k];document.getElementById('st-'+k).textContent='未提交';document.getElementById('pv-'+k).innerHTML=''})"
  );
  fs.writeFileSync(file, s);
}
