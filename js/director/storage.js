const unavailable='이 브라우저에서는 경기 기록을 저장할 수 없습니다.';
export function createMatchStorage(access,key) {
  let notice='',readable=false;
  return {
    get notice(){return notice;},
    read(){
      try {const raw=access().getItem(key);readable=true;return raw;}
      catch {readable=false;notice=unavailable;return null;}
    },
    write(raw){
      if(!readable)return; // Never overwrite a record we couldn't read.
      try {access().setItem(key,raw);notice='';}
      catch(error){notice=error.name==='QuotaExceededError'?'이 브라우저에 기록을 저장할 공간이 부족합니다.':unavailable;}
    }
  };
}
