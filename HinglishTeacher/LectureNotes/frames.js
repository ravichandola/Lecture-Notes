function videoRegion(expectedId) {
  if (location.pathname !== '/watch' || new URL(location.href).searchParams.get('v') !== expectedId) return null;
  const player = document.querySelector('#movie_player');
  const video = player?.querySelector('video.html5-main-video');
  if (!video?.videoWidth || video.seeking || player.classList.contains('ad-showing') || document.visibilityState !== 'visible') return null;
  const box = video.getBoundingClientRect();
  const left = Math.max(0, box.left);
  const top = Math.max(0, box.top);
  const width = Math.min(innerWidth, box.right) - left;
  const height = Math.min(innerHeight, box.bottom) - top;
  if (width < 160 || height < 90 || width * height < box.width * box.height * 0.85) return null;
  return {left, top, width, height, viewportWidth: innerWidth, viewportHeight: innerHeight, start: video.currentTime};
}

async function getRegion(tabId, videoId) {
  const [{result}] = await chrome.scripting.executeScript({target: {tabId}, func: videoRegion, args: [videoId]});
  return result;
}

export function sameRegion(before, after) {
  return after && Math.abs(before.start - after.start) < 3 &&
    ['left', 'top', 'width', 'height', 'viewportWidth', 'viewportHeight'].every(key => Math.abs(before[key] - after[key]) < 2);
}

export async function captureFrame(tabId, windowId, videoId) {
  const region = await getRegion(tabId, videoId);
  if (!region) return null;
  const [active] = await chrome.tabs.query({active: true, windowId});
  if (active?.id !== tabId) return null;
  const screenshot = await chrome.tabs.captureVisibleTab(windowId, {format: 'jpeg', quality: 85});
  if (!sameRegion(region, await getRegion(tabId, videoId))) return null;
  const [stillActive] = await chrome.tabs.query({active: true, windowId});
  if (stillActive?.id !== tabId) return null;

  const bitmap = await createImageBitmap(await (await fetch(screenshot)).blob());
  try {
    const canvas = document.createElement('canvas');
    const scaleX = bitmap.width / region.viewportWidth;
    const scaleY = bitmap.height / region.viewportHeight;
    canvas.width = Math.min(720, Math.round(region.width * scaleX));
    canvas.height = Math.round(canvas.width * region.height / region.width);
    canvas.getContext('2d').drawImage(bitmap,
      region.left * scaleX, region.top * scaleY, region.width * scaleX, region.height * scaleY,
      0, 0, canvas.width, canvas.height);
    return {start: region.start, image: canvas.toDataURL('image/jpeg', 0.79)};
  } finally {
    bitmap.close();
  }
}
