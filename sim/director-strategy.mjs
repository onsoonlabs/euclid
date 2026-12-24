import {DirectorMatch} from '../js/director/match.js';
import {command,legal} from '../js/director/cards.js';

// Stop at PRESENT for a chosen encounter using director-playthrough's four strategies.
export function playUntil(rules,seed,strategy,encounter=Infinity){
 const game=new DirectorMatch(rules,seed,['wing','central','patient'][seed%3]);
 while(game.phase!=='REVIEW'&&game.records.length<encounter){
  if(game.phase==='COMMAND'){
   const {possessionTeam,encounterIndex}=game.state;
   if(strategy===3||strategy===(possessionTeam==='A'?1:2)){
    const ids=rules.enabledCards.filter(id=>!legal(game.state,'A',command(id),rules,game.flow.opponentIntent));
    if(ids.length)game.queue(command(ids[(encounterIndex+seed)%ids.length]));
   }
  }
  game.advancePhase();
 }
 return game;
}
