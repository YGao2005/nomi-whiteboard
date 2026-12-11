var e=`{"t": "unit", "say": "Here is a worked example.", "marks": [{"w": 0, "do": {"op": "slide", "id": "ex-1", "title": "Worked example", "under": "teach-1"}}]}
{"t": "unit", "say": "Step one: check the cache. Step two: on a miss, read the database.", "marks": [{"w": 0, "do": {"op": "text", "slide": "ex-1", "text": "1. Check cache"}}, {"w": 5, "do": {"op": "text", "slide": "ex-1", "text": "2. Miss: read DB"}}]}
{"t": "unit", "say": "Now an easier one: what does the app do on a hit?", "marks": [{"w": 0, "do": {"op": "question", "slide": "ex-1", "text": "On a hit?"}}], "end": "wait_for_person", "ask": {"item": "ex-hit", "format": "type"}}
{"t": "done"}
`;export{e as default};