(() => {
 const API_BASE_URL='https://189-24-43-222.sslip.io';
 const $=s=>document.querySelector(s),$$=s=>document.querySelectorAll(s);
 const donation=$('#donationOverlay'),upsell=$('#upsellOverlay'),custom=$('#customAmount');
 // Faixa contínua e animações de entrada: não fazem chamadas nem alteram o pagamento.
 const marquee=$('.marquee');
 if(marquee && !marquee.querySelector('.marquee-track')){
   const text=marquee.textContent.trim(); marquee.textContent='';
   const track=document.createElement('div'); track.className='marquee-track';
   for(let i=0;i<2;i++){const span=document.createElement('span');span.textContent=text;track.appendChild(span)}
   marquee.appendChild(track);
 }
 const revealTargets=$$('main > section, .timeline-item, .faq details, .closing, .footer');
 revealTargets.forEach(el=>el.classList.add('reveal'));
 $$('.content p, .amount-card').forEach(el=>el.classList.add('reveal-child'));
 document.documentElement.classList.add('reveal-ready');
 if('IntersectionObserver' in window){
   const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{
     if(entry.isIntersecting){entry.target.classList.add('is-visible');observer.unobserve(entry.target)}
   }),{threshold:.12,rootMargin:'0px 0px -35px 0px'});
   $$('.reveal,.reveal-child').forEach(el=>observer.observe(el));
 }else{$$('.reveal,.reveal-child').forEach(el=>el.classList.add('is-visible'))}

 let selected=0,creating=false;
 const show=x=>x&&x.classList.add('show'),hide=x=>x&&x.classList.remove('show');
 const money=n=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(n);
 $$('[data-open]').forEach(b=>b.addEventListener('click',()=>{
   if(b.dataset.value){selected=Number(b.dataset.value);custom.value=String(selected);}
   $$('[data-amount]').forEach(x=>x.classList.toggle('selected',Number(x.dataset.amount)===selected));
   show(donation);
 }));
 $('#closeModal').onclick=()=>hide(donation);
 donation.addEventListener('click',e=>{if(e.target===donation)hide(donation)});
 $$('[data-amount]').forEach(b=>b.addEventListener('click',()=>{
   $$('[data-amount]').forEach(x=>x.classList.remove('selected'));b.classList.add('selected');
   selected=Number(b.dataset.amount);custom.value=String(selected);
 }));
 async function createPix(amount){
   if(creating)return; amount=Number(amount);
   if(!Number.isFinite(amount)||amount<1||amount>2000){alert('Escolha um valor entre R$ 1,00 e R$ 2.000,00.');return;}
   creating=true;const button=$('#goDonor');button.disabled=true;button.textContent='GERANDO PIX...';
   try{
     const response=await fetch(API_BASE_URL+'/api/create-pix',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({amount})});
     const result=await response.json();if(!response.ok)throw new Error(result.message||'Não foi possível gerar o Pix.');
     sessionStorage.setItem('pixCode',result.pixCode);sessionStorage.setItem('pixIdentifier',result.identifier);sessionStorage.setItem('pixAmount',String(amount));sessionStorage.setItem('pixQrDataUrl',result.qrCodeDataUrl);
     location.href='/pix.html';
   }catch(error){alert(error.message||'Erro ao gerar Pix. Tente novamente.');}
   finally{creating=false;button.disabled=false;button.textContent='♥ GERAR PIX';}
 }
 $('#goDonor').onclick=()=>{const amount=Number(custom.value||selected);createPix(amount)};
 $$('[data-extra]').forEach(b=>b.onclick=()=>{selected=Number(b.dataset.extra);hide(upsell);hide(donation);createPix(selected)});
 $$('[data-close-upsell]').forEach(b=>b.onclick=()=>hide(upsell));
})();
