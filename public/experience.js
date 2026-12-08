const header=document.querySelector('#site-header');
const invitation=document.querySelector('#invitation');
const reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function updateHeader(){
  header.classList.toggle('is-scrolled',invitation.getBoundingClientRect().top<=0);
}

window.addEventListener('scroll',updateHeader,{passive:true});

if(!reduceMotion&&'IntersectionObserver' in window){
  document.body.classList.add('motion-ready');
  const revealObserver=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(entry.isIntersecting){entry.target.classList.add('is-visible');revealObserver.unobserve(entry.target);}
    }
  },{threshold:.08,rootMargin:'0px 0px -36px 0px'});
  document.querySelectorAll('[data-reveal]').forEach(section=>revealObserver.observe(section));
}

updateHeader();
