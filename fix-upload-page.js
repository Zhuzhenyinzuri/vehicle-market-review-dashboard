const fs = require('fs');
for (const file of ['data-upload-final.html', 'data-upload-v9.html']) {
  let s = fs.readFileSync(file, 'utf8');
  s = s.replace(
    "vehicle.innerHTML=names.map(n=>`<option value=\"${n}\">${n}</option>`).join('');",
    "vehicle.innerHTML=`<option value=\"\" selected disabled>请选择车型</option>`+names.map(n=>`<option value=\"${n}\">${n}</option>`).join('');"
  );
  s = s.replace(
    "const ym=`${month.value}-01`;let done=0;try{",
    "if(!vehicle.value){result.textContent='请先选择车型';return}const ym=`${month.value}-01`;const vehicleLookup=await db.from('vehicle_models').select('id').eq('name',vehicle.value).maybeSingle();const vehicleId=vehicleLookup.data?.id||vehicle.value;let done=0;try{"
  );
  fs.writeFileSync(file, s);
}
