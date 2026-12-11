var e=`{"t": "unit", "say": "Try this one: a profile page reads a slow database.", "marks": [{"w": 0, "do": {"op": "slide", "id": "try-1", "title": "Try first"}}, {"w": 4, "do": {"op": "text", "slide": "try-1", "text": "Profile page, slow database"}}]}
{"t": "unit", "say": "How would you make reads fast?", "marks": [{"w": 0, "do": {"op": "question", "slide": "try-1", "text": "Make reads fast"}}], "end": "wait_for_person", "ask": {"item": "try-profile", "format": "draw"}}
{"t": "done"}
{"t": "unit", "say": "Practice: the product list changes once an hour.", "marks": [{"w": 0, "do": {"op": "slide", "id": "prac-1", "title": "Practice", "under": "teach-1"}}]}
{"t": "unit", "say": "Pick a TTL and say why.", "marks": [{"w": 0, "do": {"op": "question", "slide": "prac-1", "text": "Pick a TTL"}}], "end": "wait_for_person", "ask": {"item": "prac-ttl", "format": "type"}}
{"t": "done"}
{"t": "unit", "say": "Next: the cache server restarts at peak time.", "marks": [{"w": 0, "do": {"op": "slide", "id": "prac-2", "title": "Practice", "under": "teach-1"}}]}
{"t": "unit", "say": "What happens to the database?", "marks": [{"w": 0, "do": {"op": "question", "slide": "prac-2", "text": "After a restart"}}], "end": "wait_for_person", "ask": {"item": "prac-restart", "format": "type"}}
{"t": "done"}
{"t": "unit", "say": "One more: two writers update the same key.", "marks": [{"w": 0, "do": {"op": "slide", "id": "prac-3", "title": "Practice", "under": "teach-1"}}]}
{"t": "unit", "say": "Which write wins in the cache?", "marks": [{"w": 0, "do": {"op": "question", "slide": "prac-3", "text": "Two writers"}}], "end": "wait_for_person", "ask": {"item": "prac-race", "format": "type"}}
{"t": "done"}
`;export{e as default};