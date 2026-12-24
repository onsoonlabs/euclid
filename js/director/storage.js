const unavailable='이 브라우저에서는 경기 기록을 저장할 수 없습니다.';
export function createMatchStorage(access,key,onConflict) {
  let notice='',readable=false,lastRaw=null,lastSnapshot=null,conflicted=false;
  function check(raw){
    if(readable&&!conflicted&&raw!==null&&raw!==lastRaw){conflicted=true;onConflict();}
  }
  return {
    // Queued events can carry an older value than the one stored now.
    recheck(){try {check(access().getItem(key));} catch {}},
    get conflicted(){return conflicted;},
    get notice(){return notice;},
    read(){
      try {lastRaw=access().getItem(key);readable=true;return lastRaw;}
      catch {readable=false;notice=unavailable;return null;}
    },
    // Restoring pauses the game, so the local snapshot can differ from the stored text.
    restored(snapshot){lastSnapshot=snapshot;},
    write(raw,claim=false){
      if(!readable)return false; // Never overwrite a record we couldn't read.
      try {
        const store=access(),current=store.getItem(key);
        if(claim){conflicted=false;lastRaw=current;lastSnapshot=null;}
        else {
          check(current);
          if(conflicted)return false;
          if(current!==null&&raw===lastSnapshot)return true;
        }
        store.setItem(key,raw);lastRaw=lastSnapshot=raw;notice='';return true;
      }
      catch(error){notice=error.name==='QuotaExceededError'?'이 브라우저에 기록을 저장할 공간이 부족합니다.':unavailable;return false;}
    }
  };
}
