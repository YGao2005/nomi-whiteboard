var e=`{"t": "unit", "say": "Guess first: where would you put a cache for a busy read API?", "marks": [{"w": 0, "do": {"op": "slide", "id": "prime-1", "title": "Guess"}}], "end": "wait_for_person", "ask": {"item": "prime-where", "format": "type"}}
{"t": "done"}
{"t": "unit", "say": "And what could go wrong when the data changes?", "marks": [{"w": 0, "do": {"op": "question", "slide": "prime-1", "text": "What goes wrong?"}}], "end": "wait_for_person", "ask": {"item": "prime-stale", "format": "type"}}
{"t": "done"}
{"t": "unit", "say": "New case: a news site gets a spike on one story. What do you cache, and for how long?", "marks": [{"w": 0, "do": {"op": "slide", "id": "check-1", "title": "Check", "under": "teach-1"}}, {"w": 3, "do": {"op": "question", "slide": "check-1", "text": "Spike on one story"}}], "end": "wait_for_person", "ask": {"item": "check-spike", "format": "type"}}
{"t": "done"}
{"t": "unit", "say": "Quick check: in one line, what is cache-aside?", "marks": [{"w": 0, "do": {"op": "slide", "id": "quick-1", "title": "Quick check"}}], "end": "wait_for_person", "ask": {"item": "quick-aside", "format": "type"}}
{"t": "done"}
`;export{e as default};