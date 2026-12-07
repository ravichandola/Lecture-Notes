var a=new URL("study.html",location.href);a.search=location.search;a.hash=location.hash;a.searchParams.has("tab")||a.searchParams.set("tab","notes");location.replace(a.href);
