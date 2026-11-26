(async()=>{ App.cd3.ry=180; cd3Apply(); return JSON.stringify({now:App.cd3.ry,var:document.querySelector('#cdcase').style.getPropertyValue('--ry')}); })()
