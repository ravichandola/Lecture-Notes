export function installMockEnv({
  videoId = 'vid1',
  title = 'Sample Lecture',
  duration = 600,
  time = 45,
  paused = false,
  ad = false,
  cues = [],
  chapters = [],
  chapterSource = 'none',
  geminiKey = 'test-key',
  geminiHandler = null,
} = {}) {
  const dbStore = new Map();
  const localMem = new Map();
  const sessionMem = new Map(geminiKey ? [['geminiKey', geminiKey]] : []);
  const posted = [];

  globalThis.IDBKeyRange = {only: v => v, upperBound: v => v};
  globalThis.BroadcastChannel = class MockBroadcastChannel {
    constructor(name) {
      this.name = name;
      this.onmessage = null;
    }
    postMessage(data) {
      posted.push(data);
    }
    close() {}
  };

  function makeReq(val) {
    const req = {result: val, onsuccess: null, onerror: null};
    queueMicrotask(() => req.onsuccess?.({target: req}));
    return req;
  }

  globalThis.indexedDB = {
    open() {
      const store = {
        index: () => ({
          getAll: v =>
            makeReq(
              [...dbStore.entries()]
                .filter(([k]) => k.startsWith(v + '::'))
                .map(([k, value]) => ({videoId: v, part: k.slice(v.length + 2), value})),
            ),
          openKeyCursor: v => {
            const keys = [...dbStore.keys()].filter(k => k.startsWith(v + '::')).map(k => [v, k.slice(v.length + 2)]);
            let idx = 0;
            const req = {result: null, onsuccess: null};
            const step = () => {
              req.result =
                idx >= keys.length
                  ? null
                  : {
                      primaryKey: keys[idx],
                      continue: () => {
                        idx++;
                        queueMicrotask(step);
                      },
                    };
              req.onsuccess?.({target: req});
            };
            queueMicrotask(step);
            return req;
          },
        }),
        get: ([v, p]) =>
          makeReq(dbStore.has(v + '::' + p) ? {videoId: v, part: p, value: dbStore.get(v + '::' + p)} : undefined),
        put: r => {
          dbStore.set(r.videoId + '::' + r.part, r.value);
        },
        delete: ([v, p]) => {
          dbStore.delete(v + '::' + p);
        },
      };
      const db = {
        objectStoreNames: {contains: () => true},
        transaction: () => {
          const tx = {objectStore: () => store, oncomplete: null};
          setTimeout(() => tx.oncomplete?.(), 4);
          return tx;
        },
      };
      const req = {result: db, onsuccess: null, onerror: null};
      queueMicrotask(() => req.onsuccess?.({target: req}));
      return req;
    },
  };

  const state = {
    videoId,
    title,
    duration,
    time,
    paused,
    ad,
    cues,
    chapters,
    chapterSource,
    activeTab: {id: 1, url: 'https://www.youtube.com/watch?v=' + videoId},
    throwNext: null,
  };
  let onActivated = null;

  globalThis.chrome = {
    storage: {
      session: {
        get: async k => ({[k]: sessionMem.get(k)}),
        set: async obj => {
          for (const [k, v] of Object.entries(obj)) sessionMem.set(k, v);
        },
        remove: async k => sessionMem.delete(k),
      },
      local: {
        get: async k => ({[k]: localMem.get(k)}),
        set: async obj => {
          for (const [k, v] of Object.entries(obj)) localMem.set(k, v);
        },
      },
    },
    permissions: {
      contains: async () => true,
      request: async () => true,
    },
    tabs: {
      query: async () => [state.activeTab],
      get: async id => (id === 1 ? {id: 1, url: 'https://www.youtube.com/watch?v=' + state.videoId} : null),
      onActivated: {
        addListener: fn => {
          onActivated = fn;
        },
        removeListener: () => {},
      },
      onUpdated: {addListener: () => {}, removeListener: () => {}},
      onRemoved: {addListener: () => {}, removeListener: () => {}},
    },
    scripting: {
      executeScript: async ({args, func, world}) => {
        if (state.throwNext) throw state.throwNext;
        if (func?.name === 'inspectDomHealth') {
          return [
            {
              result: {
                isWatchPage: true,
                videoId: state.videoId,
                flexyFound: true,
                flexyMatches: true,
                playerFound: true,
                videoFound: true,
                readyState: 4,
                duration: state.duration,
                ad: state.ad,
                captionWindowFound: true,
                ccButtonFound: state.cues.length > 0,
                ccButtonDisabled: state.cues.length === 0,
                ccEnabled: state.cues.length > 0,
                textTracksCount: state.cues.length > 0 ? 1 : 0,
                activeTrackCues: state.cues.length,
                transcriptSegmentsVisible: state.cues.length,
                showTranscriptButtonFound: state.cues.length > 0,
                capturedLines: state.cues.length,
              },
            },
          ];
        }
        if (func?.name === 'inspectChaptersHealth') {
          return [
            {
              result: {
                hasWatchData: true,
                hasInitialData: true,
                nativeMarkers: state.chapters.length,
                panelMarkersCount: state.chapters.length,
                descriptionLength: 250,
                detectedSource: state.chapterSource,
                chapterCount: state.chapters.length,
              },
            },
          ];
        }
        if (world === 'MAIN') {
          if (state.chapters.length < 2) return [{result: null}];
          return [{result: {source: state.chapterSource || 'native', rows: state.chapters}}];
        }
        if (args?.length === 2) {
          return [
            {
              result: {
                id: state.videoId,
                title: state.title,
                duration: state.duration,
                time: state.time,
                paused: state.paused,
                ad: state.ad,
                seeking: false,
                transcript: [],
                cues: state.cues,
                captions: [],
                fullTrack: true,
              },
            },
          ];
        }
        return [{result: true}];
      },
    },
    runtime: {getURL: p => 'chrome-extension://test/' + p},
  };

  globalThis.fetch = async (url, init) => {
    if (geminiHandler) return geminiHandler(url, init);
    return {
      ok: true,
      status: 200,
      headers: {get: () => null},
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    topics: [
                      {
                        heading: 'Concept Summary',
                        explanation: 'Core **concept** explained with `code`.',
                        cue: 0,
                        points: [{text: 'Key detail verified from captions.', cue: 0}],
                      },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
    };
  };

  return {dbStore, localMem, sessionMem, posted, state, triggerNav: () => onActivated?.()};
}
