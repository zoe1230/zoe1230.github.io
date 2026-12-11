import {cachedCloud,storeCloud} from './cloud-loader.mjs';
let scriptUrl;
function createStreamWorker() {
  // The build embeds this small worker so starting a cloud needs no extra script request.
  if(typeof __CLOUD_STREAM_WORKER__ === 'string') {
    scriptUrl ||= URL.createObjectURL(new Blob([__CLOUD_STREAM_WORKER__],{type:'text/javascript'}));
    return new Worker(scriptUrl);
  }
  return new Worker(new URL('./cloud-stream-worker.js?v=5',import.meta.url));
}
export function getStreamCloud(url,signal,progress,viewMatrix,onPartial,dependencies={}) {
  signal.throwIfAborted();
  const cached=cachedCloud(url,viewMatrix);if(cached)return Promise.resolve(cached);
  return new Promise((resolve,reject)=>{
    const worker=dependencies.worker?.() || createStreamWorker();
    let timer,finished=false;
    function finish(error,data){
      if(finished)return;finished=true;clearTimeout(timer);signal.removeEventListener('abort',abort);worker.terminate();
      if(error)reject(error);else{storeCloud(url,viewMatrix,data);resolve(data);}
    }
    function watchdog(){clearTimeout(timer);timer=setTimeout(()=>finish(Error('The point cloud download timed out. Please retry.')),30000);}
    const abort=()=>finish(new DOMException('Aborted','AbortError'));
    worker.onmessage=({data:message})=>{
      if(finished)return;watchdog();
      if(message.type==='progress')progress?.(message.received,message.total,'download');
      else if(message.type==='partial')onPartial?.(message.data);
      else if(message.type==='done')finish(null,message.data);
      else if(message.type==='error')finish(Error(message.error));
    };
    worker.onerror=()=>finish(Error('Could not decode the point cloud'));
    signal.addEventListener('abort',abort,{once:true});watchdog();
    worker.postMessage({url,viewMatrix});if(signal.aborted)abort();
  });
}
