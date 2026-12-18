(() => {
 const API_BASE_URL='https://189-24-43-222.sslip.io';
 const code=sessionStorage.getItem('pixCode');
 const identifier=sessionStorage.getItem('pixIdentifier');
 const amount=Number(sessionStorage.getItem('pixAmount')||0);
 const qrDataUrl=sessionStorage.getItem('pixQrDataUrl');
 const field=document.querySelector('#pixCode'),qr=document.querySelector('#pixQr');
 const status=document.querySelector('#paymentStatus'),message=document.querySelector('#pollMessage');
 if(!identifier||!code){message.textContent='Cobrança não encontrada. Volte ao site e gere um novo Pix.';return;}
 field.value=code;
 const amountLabel=document.createElement('p');amountLabel.className='status';
 amountLabel.textContent='Valor da contribuição: '+new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(amount);
 document.querySelector('.pixpage h1').after(amountLabel);
 if(qrDataUrl){qr.src=qrDataUrl;}else{message.textContent='QR Code indisponível. Use o Pix Copia e Cola.';}
 document.querySelector('#copyPix').onclick=async()=>{try{await navigator.clipboard.writeText(code);message.textContent='Código Pix copiado! Cole no aplicativo do seu banco.'}catch(e){field.focus();field.select();document.execCommand('copy');message.textContent='Código Pix copiado!'}};
 let attempts=0;async function poll(){
   try{const r=await fetch(API_BASE_URL+'/api/payment-status?identifier='+encodeURIComponent(identifier),{cache:'no-store'});const j=await r.json();
     if(r.ok&&j.status==='completed'){status.textContent='Pagamento confirmado! Obrigado pela ajuda.';message.textContent='Sua contribuição foi confirmada.';sessionStorage.removeItem('pixCode');sessionStorage.removeItem('pixIdentifier');sessionStorage.removeItem('pixAmount');sessionStorage.removeItem('pixQrDataUrl');location.href='/obrigado.html';return;}
     if(r.ok&&['failed','refunded','med'].includes(j.status)){status.textContent='Esta cobrança não está mais pendente. Gere um novo Pix se desejar.';return;}
   }catch(e){}
   attempts++;if(attempts<180)setTimeout(poll,8000);else message.textContent='A confirmação ainda não chegou. Confira o pagamento no aplicativo do seu banco.';
 }
 document.querySelector('#pixCode').addEventListener('click',e=>e.target.select());poll();
})();
