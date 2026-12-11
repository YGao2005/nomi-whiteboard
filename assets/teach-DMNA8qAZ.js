var e=`{"t": "unit", "say": "A recursive function calls itself on a smaller input.", "marks": [{"w": 0, "do": {"op": "slide", "id": "lec-1", "title": "Recursion", "topic": true}}]}
{"t": "unit", "say": "Predict: what stops it?", "marks": [], "end": "wait_for_person", "ask": {"item": "lec-p1", "format": "type"}}
{"t": "done"}
{"t": "unit", "say": "The base case stops the calls.", "marks": [{"w": 1, "do": {"op": "slide", "id": "lec-2", "title": "Base case"}}]}
{"t": "unit", "say": "Predict: what if the base case is missing?", "marks": [], "end": "wait_for_person", "ask": {"item": "lec-p2", "format": "type"}}
{"t": "done"}
{"t": "unit", "say": "Each call waits on a stack until its child returns.", "marks": [{"w": 0, "do": {"op": "slide", "id": "lec-3", "title": "The stack"}}]}
{"t": "unit", "say": "Predict: which call returns first?", "marks": [], "end": "wait_for_person", "ask": {"item": "lec-p3", "format": "type"}}
{"t": "done"}
{"t": "unit", "say": "The last call returns first, then the stack unwinds.", "marks": [{"w": 0, "do": {"op": "slide", "id": "lec-4", "title": "Unwind"}}]}
{"t": "done", "finished": true}
`;export{e as default};