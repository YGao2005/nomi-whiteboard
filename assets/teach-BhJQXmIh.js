var e=`{"t": "unit", "say": "A cache keeps a copy of data close to where it is read.", "marks": [{"w": 0, "do": {"op": "slide", "id": "teach-1", "title": "Cache-aside", "topic": true}}, {"w": 4, "do": {"op": "text", "slide": "teach-1", "text": "Copy near the reader"}}]}
{"t": "unit", "say": "On a miss, the app reads the database, then writes the cache.", "marks": [{"w": 3, "do": {"op": "text", "slide": "teach-1", "text": "Miss: read DB, fill cache"}}]}
{"t": "unit", "say": "Explain it back: what happens on a miss?", "marks": [{"w": 0, "do": {"op": "question", "slide": "teach-1", "text": "Explain a miss"}}], "end": "wait_for_person", "ask": {"item": "teach-miss", "format": "type"}}
{"t": "done", "finished": true}
`;export{e as default};