var e=`{
 "v": 1,
 "id": "anatomy",
 "version": 2,
 "title": "Anatomy illustrations",
 "licence": "CC-BY-4.0",
 "source": {
  "name": "Servier Medical Art",
  "url": "https://smart.servier.com",
  "revision": "2026-12-06"
 },
 "credit": "Servier Medical Art, CC BY 4.0",
 "topics": [
  "anatomy",
  "anatomical",
  "biology",
  "biological",
  "physiology",
  "nursing",
  "medicine",
  "medical",
  "body",
  "organ",
  "heart",
  "cardiac",
  "cardiovascular",
  "circulation",
  "blood",
  "lung",
  "respiratory",
  "respiration",
  "breathing",
  "breath",
  "breathe",
  "alveoli",
  "cell",
  "neuron",
  "nerve",
  "nervous",
  "brain",
  "kidney",
  "renal",
  "urinary"
 ],
 "prompt": "Anatomy. Real anatomy is hard to draw by hand: use a checked picture. at(part) gives the board point of a named part: point tags and arrows there. In part names, left and right mean the person's own left and right (the viewer's left is the person's right side). Draw your own arrows, highlights and labels on top with the pen. Keep the picture in one place across the slide, so your marks stay on their parts. The board adds the source credit in the corner: do not write it.\\nPictures, K.image(g, \\"name\\", cx, cy, height) returns { x, y, w, h, at(part) }. Use only the parts listed.\\n  heart-front: front view of a human heart cut open: four chambers, valves, aorta, vena cava, pulmonary vessels; the viewer's left is the person's right side. Width is 0.81 x height. Parts: right atrium, right ventricle, left atrium, left ventricle, interventricular septum, aorta, superior vena cava, inferior vena cava, pulmonary artery, pulmonary veins, heart wall (myocardium).\\n  lungs: front view of a pair of human lungs with the windpipe (trachea) on top, both lungs split into lobes; the viewer's left is the person's right. Width is 1.12 x height. Parts: trachea, right lung, left lung, right lung upper lobe, bronchus.\\n  kidney: a human kidney cut open lengthwise: the outer layers, the cream wedge-shaped pyramids, the central collecting space and the tube leaving at the bottom. Width is 0.66 x height. Parts: renal pyramid, renal pelvis, ureter.\\n  neuron: one nerve cell (neuron) standing upright: a body with branching fibres on top, a long fibre with a segmented sheath down the middle, and small branches at the bottom. Width is 0.53 x height. Parts: cell body, nucleus, axon terminals.\\n  airways: inside of a lung at small scale: an air tube entering at the top left, branching into smaller tubes that end in clusters of round air sacs, wrapped in a net of blue and red blood vessels. Width is 0.73 x height. Parts: bronchus, cluster of alveoli, capillary network around the alveoli.\\n  cell: one cell: a large round purple nucleus inside a teal body, with a thin dark outline. Width is 1.07 x height. Parts: nucleus.",
 "items": [
  {
   "name": "heart-front",
   "kind": "image",
   "file": "items/heart-front-83d179d0.webp",
   "tags": [
    "heart",
    "cardiac",
    "chambers",
    "valves"
   ],
   "meaning": "front view of a human heart cut open: four chambers, valves, aorta, vena cava, pulmonary vessels; the viewer's left is the person's right side",
   "aspect": 0.808,
   "credit": "Heart: Servier Medical Art, CC BY 4.0",
   "parts": [
    {
     "name": "right atrium",
     "at": [
      0.23,
      0.48
     ],
     "region": [
      [
       0.256,
       0.48
      ],
      [
       0.253,
       0.491
      ],
      [
       0.243,
       0.498
      ],
      [
       0.23,
       0.501
      ],
      [
       0.217,
       0.498
      ],
      [
       0.207,
       0.491
      ],
      [
       0.204,
       0.48
      ],
      [
       0.207,
       0.469
      ],
      [
       0.217,
       0.462
      ],
      [
       0.23,
       0.459
      ],
      [
       0.243,
       0.462
      ],
      [
       0.253,
       0.469
      ]
     ]
    },
    {
     "name": "right ventricle",
     "at": [
      0.4,
      0.64
     ],
     "region": [
      [
       0.426,
       0.64
      ],
      [
       0.423,
       0.651
      ],
      [
       0.413,
       0.658
      ],
      [
       0.4,
       0.661
      ],
      [
       0.387,
       0.658
      ],
      [
       0.377,
       0.651
      ],
      [
       0.374,
       0.64
      ],
      [
       0.377,
       0.629
      ],
      [
       0.387,
       0.622
      ],
      [
       0.4,
       0.619
      ],
      [
       0.413,
       0.622
      ],
      [
       0.423,
       0.629
      ]
     ]
    },
    {
     "name": "left atrium",
     "at": [
      0.72,
      0.41
     ],
     "region": [
      [
       0.746,
       0.41
      ],
      [
       0.743,
       0.421
      ],
      [
       0.733,
       0.428
      ],
      [
       0.72,
       0.431
      ],
      [
       0.707,
       0.428
      ],
      [
       0.697,
       0.421
      ],
      [
       0.694,
       0.41
      ],
      [
       0.697,
       0.399
      ],
      [
       0.707,
       0.392
      ],
      [
       0.72,
       0.389
      ],
      [
       0.733,
       0.392
      ],
      [
       0.743,
       0.399
      ]
     ]
    },
    {
     "name": "left ventricle",
     "at": [
      0.72,
      0.62
     ],
     "region": [
      [
       0.746,
       0.62
      ],
      [
       0.743,
       0.631
      ],
      [
       0.733,
       0.638
      ],
      [
       0.72,
       0.641
      ],
      [
       0.707,
       0.638
      ],
      [
       0.697,
       0.631
      ],
      [
       0.694,
       0.62
      ],
      [
       0.697,
       0.609
      ],
      [
       0.707,
       0.602
      ],
      [
       0.72,
       0.599
      ],
      [
       0.733,
       0.602
      ],
      [
       0.743,
       0.609
      ]
     ]
    },
    {
     "name": "interventricular septum",
     "at": [
      0.57,
      0.68
     ],
     "region": [
      [
       0.596,
       0.68
      ],
      [
       0.593,
       0.691
      ],
      [
       0.583,
       0.698
      ],
      [
       0.57,
       0.701
      ],
      [
       0.557,
       0.698
      ],
      [
       0.547,
       0.691
      ],
      [
       0.544,
       0.68
      ],
      [
       0.547,
       0.669
      ],
      [
       0.557,
       0.662
      ],
      [
       0.57,
       0.659
      ],
      [
       0.583,
       0.662
      ],
      [
       0.593,
       0.669
      ]
     ]
    },
    {
     "name": "aorta",
     "at": [
      0.54,
      0.12
     ],
     "region": [
      [
       0.566,
       0.12
      ],
      [
       0.563,
       0.131
      ],
      [
       0.553,
       0.138
      ],
      [
       0.54,
       0.141
      ],
      [
       0.527,
       0.138
      ],
      [
       0.517,
       0.131
      ],
      [
       0.514,
       0.12
      ],
      [
       0.517,
       0.109
      ],
      [
       0.527,
       0.102
      ],
      [
       0.54,
       0.099
      ],
      [
       0.553,
       0.102
      ],
      [
       0.563,
       0.109
      ]
     ]
    },
    {
     "name": "superior vena cava",
     "at": [
      0.19,
      0.2
     ],
     "region": [
      [
       0.216,
       0.2
      ],
      [
       0.213,
       0.211
      ],
      [
       0.203,
       0.218
      ],
      [
       0.19,
       0.221
      ],
      [
       0.177,
       0.218
      ],
      [
       0.167,
       0.211
      ],
      [
       0.164,
       0.2
      ],
      [
       0.167,
       0.189
      ],
      [
       0.177,
       0.182
      ],
      [
       0.19,
       0.179
      ],
      [
       0.203,
       0.182
      ],
      [
       0.213,
       0.189
      ]
     ]
    },
    {
     "name": "inferior vena cava",
     "at": [
      0.2,
      0.91
     ],
     "region": [
      [
       0.226,
       0.91
      ],
      [
       0.223,
       0.921
      ],
      [
       0.213,
       0.928
      ],
      [
       0.2,
       0.931
      ],
      [
       0.187,
       0.928
      ],
      [
       0.177,
       0.921
      ],
      [
       0.174,
       0.91
      ],
      [
       0.177,
       0.899
      ],
      [
       0.187,
       0.892
      ],
      [
       0.2,
       0.889
      ],
      [
       0.213,
       0.892
      ],
      [
       0.223,
       0.899
      ]
     ]
    },
    {
     "name": "pulmonary artery",
     "at": [
      0.7,
      0.23
     ],
     "region": [
      [
       0.726,
       0.23
      ],
      [
       0.723,
       0.241
      ],
      [
       0.713,
       0.248
      ],
      [
       0.7,
       0.251
      ],
      [
       0.687,
       0.248
      ],
      [
       0.677,
       0.241
      ],
      [
       0.674,
       0.23
      ],
      [
       0.677,
       0.219
      ],
      [
       0.687,
       0.212
      ],
      [
       0.7,
       0.209
      ],
      [
       0.713,
       0.212
      ],
      [
       0.723,
       0.219
      ]
     ]
    },
    {
     "name": "pulmonary veins",
     "at": [
      0.87,
      0.38
     ],
     "region": [
      [
       0.896,
       0.38
      ],
      [
       0.893,
       0.391
      ],
      [
       0.883,
       0.398
      ],
      [
       0.87,
       0.401
      ],
      [
       0.857,
       0.398
      ],
      [
       0.847,
       0.391
      ],
      [
       0.844,
       0.38
      ],
      [
       0.847,
       0.369
      ],
      [
       0.857,
       0.362
      ],
      [
       0.87,
       0.359
      ],
      [
       0.883,
       0.362
      ],
      [
       0.893,
       0.369
      ]
     ]
    },
    {
     "name": "heart wall (myocardium)",
     "at": [
      0.88,
      0.68
     ],
     "region": [
      [
       0.906,
       0.68
      ],
      [
       0.903,
       0.691
      ],
      [
       0.893,
       0.698
      ],
      [
       0.88,
       0.701
      ],
      [
       0.867,
       0.698
      ],
      [
       0.857,
       0.691
      ],
      [
       0.854,
       0.68
      ],
      [
       0.857,
       0.669
      ],
      [
       0.867,
       0.662
      ],
      [
       0.88,
       0.659
      ],
      [
       0.893,
       0.662
      ],
      [
       0.903,
       0.669
      ]
     ]
    }
   ],
   "check": {
    "by": "gpt-6-luna",
    "named": "Right atrium; Right ventricle; Left atrium; Left ventricle; Interventricular septum; Aortic arch; Superior vena cava; Inferior vena cava; Left pulmonary artery; Left superior pulmonary vein; Myocardium of the left ventricular wall",
    "person": false
   }
  },
  {
   "name": "lungs",
   "kind": "image",
   "file": "items/lungs-d06e9811.webp",
   "tags": [
    "lungs",
    "respiratory",
    "trachea",
    "lobes"
   ],
   "meaning": "front view of a pair of human lungs with the windpipe (trachea) on top, both lungs split into lobes; the viewer's left is the person's right",
   "aspect": 1.124,
   "credit": "Lungs: Servier Medical Art, CC BY 4.0",
   "parts": [
    {
     "name": "trachea",
     "at": [
      0.5,
      0.2
     ],
     "region": [
      [
       0.521,
       0.2
      ],
      [
       0.518,
       0.212
      ],
      [
       0.511,
       0.221
      ],
      [
       0.5,
       0.224
      ],
      [
       0.489,
       0.221
      ],
      [
       0.482,
       0.212
      ],
      [
       0.479,
       0.2
      ],
      [
       0.482,
       0.188
      ],
      [
       0.489,
       0.179
      ],
      [
       0.5,
       0.176
      ],
      [
       0.511,
       0.179
      ],
      [
       0.518,
       0.188
      ]
     ]
    },
    {
     "name": "right lung",
     "at": [
      0.25,
      0.35
     ],
     "region": [
      [
       0.271,
       0.35
      ],
      [
       0.268,
       0.362
      ],
      [
       0.261,
       0.371
      ],
      [
       0.25,
       0.374
      ],
      [
       0.239,
       0.371
      ],
      [
       0.232,
       0.362
      ],
      [
       0.229,
       0.35
      ],
      [
       0.232,
       0.338
      ],
      [
       0.239,
       0.329
      ],
      [
       0.25,
       0.326
      ],
      [
       0.261,
       0.329
      ],
      [
       0.268,
       0.338
      ]
     ]
    },
    {
     "name": "left lung",
     "at": [
      0.75,
      0.4
     ],
     "region": [
      [
       0.771,
       0.4
      ],
      [
       0.768,
       0.412
      ],
      [
       0.761,
       0.421
      ],
      [
       0.75,
       0.424
      ],
      [
       0.739,
       0.421
      ],
      [
       0.732,
       0.412
      ],
      [
       0.729,
       0.4
      ],
      [
       0.732,
       0.388
      ],
      [
       0.739,
       0.379
      ],
      [
       0.75,
       0.376
      ],
      [
       0.761,
       0.379
      ],
      [
       0.768,
       0.388
      ]
     ]
    },
    {
     "name": "right lung upper lobe",
     "at": [
      0.25,
      0.25
     ],
     "region": [
      [
       0.271,
       0.25
      ],
      [
       0.268,
       0.262
      ],
      [
       0.261,
       0.271
      ],
      [
       0.25,
       0.274
      ],
      [
       0.239,
       0.271
      ],
      [
       0.232,
       0.262
      ],
      [
       0.229,
       0.25
      ],
      [
       0.232,
       0.238
      ],
      [
       0.239,
       0.229
      ],
      [
       0.25,
       0.226
      ],
      [
       0.261,
       0.229
      ],
      [
       0.268,
       0.238
      ]
     ]
    },
    {
     "name": "bronchus",
     "at": [
      0.48,
      0.43
     ],
     "region": [
      [
       0.501,
       0.43
      ],
      [
       0.498,
       0.442
      ],
      [
       0.491,
       0.451
      ],
      [
       0.48,
       0.454
      ],
      [
       0.469,
       0.451
      ],
      [
       0.462,
       0.442
      ],
      [
       0.459,
       0.43
      ],
      [
       0.462,
       0.418
      ],
      [
       0.469,
       0.409
      ],
      [
       0.48,
       0.406
      ],
      [
       0.491,
       0.409
      ],
      [
       0.498,
       0.418
      ]
     ]
    }
   ],
   "check": {
    "by": "gpt-6-luna",
    "named": "Trachea; Right superior (upper) lobe of the lung; Left superior (upper) lobe of the lung; Right superior (upper) lobe of the lung; Right main (primary) bronchus",
    "person": false
   }
  },
  {
   "name": "kidney",
   "kind": "image",
   "file": "items/kidney-fca512d9.webp",
   "tags": [
    "kidney",
    "renal",
    "urinary"
   ],
   "meaning": "a human kidney cut open lengthwise: the outer layers, the cream wedge-shaped pyramids, the central collecting space and the tube leaving at the bottom",
   "aspect": 0.658,
   "credit": "Kidney: Servier Medical Art, CC BY 4.0",
   "parts": [
    {
     "name": "renal pyramid",
     "at": [
      0.43,
      0.17
     ],
     "region": [
      [
       0.463,
       0.17
      ],
      [
       0.458,
       0.181
      ],
      [
       0.446,
       0.189
      ],
      [
       0.43,
       0.191
      ],
      [
       0.414,
       0.189
      ],
      [
       0.402,
       0.181
      ],
      [
       0.397,
       0.17
      ],
      [
       0.402,
       0.159
      ],
      [
       0.414,
       0.151
      ],
      [
       0.43,
       0.149
      ],
      [
       0.446,
       0.151
      ],
      [
       0.458,
       0.159
      ]
     ]
    },
    {
     "name": "renal pelvis",
     "at": [
      0.5,
      0.45
     ],
     "region": [
      [
       0.532,
       0.45
      ],
      [
       0.528,
       0.461
      ],
      [
       0.516,
       0.469
      ],
      [
       0.5,
       0.471
      ],
      [
       0.484,
       0.469
      ],
      [
       0.472,
       0.461
      ],
      [
       0.468,
       0.45
      ],
      [
       0.472,
       0.439
      ],
      [
       0.484,
       0.431
      ],
      [
       0.5,
       0.429
      ],
      [
       0.516,
       0.431
      ],
      [
       0.528,
       0.439
      ]
     ]
    },
    {
     "name": "ureter",
     "at": [
      0.95,
      0.9
     ],
     "region": [
      [
       0.982,
       0.9
      ],
      [
       0.978,
       0.911
      ],
      [
       0.966,
       0.919
      ],
      [
       0.95,
       0.921
      ],
      [
       0.934,
       0.919
      ],
      [
       0.922,
       0.911
      ],
      [
       0.917,
       0.9
      ],
      [
       0.922,
       0.889
      ],
      [
       0.934,
       0.881
      ],
      [
       0.95,
       0.879
      ],
      [
       0.966,
       0.881
      ],
      [
       0.978,
       0.889
      ]
     ]
    }
   ],
   "check": {
    "by": "gpt-6-luna",
    "named": "Renal pyramid (renal medulla); Renal pelvis; Ureter",
    "person": false
   }
  },
  {
   "name": "neuron",
   "kind": "image",
   "file": "items/neuron-57533626.webp",
   "tags": [
    "neuron",
    "nerve cell",
    "axon",
    "dendrite"
   ],
   "meaning": "one nerve cell (neuron) standing upright: a body with branching fibres on top, a long fibre with a segmented sheath down the middle, and small branches at the bottom",
   "aspect": 0.531,
   "credit": "Neuron: Servier Medical Art, CC BY 4.0",
   "parts": [
    {
     "name": "cell body",
     "at": [
      0.47,
      0.34
     ],
     "region": [
      [
       0.51,
       0.34
      ],
      [
       0.505,
       0.351
      ],
      [
       0.49,
       0.358
      ],
      [
       0.47,
       0.361
      ],
      [
       0.45,
       0.358
      ],
      [
       0.435,
       0.351
      ],
      [
       0.43,
       0.34
      ],
      [
       0.435,
       0.329
      ],
      [
       0.45,
       0.322
      ],
      [
       0.47,
       0.319
      ],
      [
       0.49,
       0.322
      ],
      [
       0.505,
       0.329
      ]
     ]
    },
    {
     "name": "nucleus",
     "at": [
      0.55,
      0.29
     ],
     "region": [
      [
       0.59,
       0.29
      ],
      [
       0.585,
       0.301
      ],
      [
       0.57,
       0.308
      ],
      [
       0.55,
       0.311
      ],
      [
       0.53,
       0.308
      ],
      [
       0.515,
       0.301
      ],
      [
       0.51,
       0.29
      ],
      [
       0.515,
       0.279
      ],
      [
       0.53,
       0.272
      ],
      [
       0.55,
       0.269
      ],
      [
       0.57,
       0.272
      ],
      [
       0.585,
       0.279
      ]
     ]
    },
    {
     "name": "axon terminals",
     "at": [
      0.5,
      0.98
     ],
     "region": [
      [
       0.54,
       0.98
      ],
      [
       0.535,
       0.991
      ],
      [
       0.52,
       0.998
      ],
      [
       0.5,
       1
      ],
      [
       0.48,
       0.998
      ],
      [
       0.465,
       0.991
      ],
      [
       0.46,
       0.98
      ],
      [
       0.465,
       0.969
      ],
      [
       0.48,
       0.962
      ],
      [
       0.5,
       0.959
      ],
      [
       0.52,
       0.962
      ],
      [
       0.535,
       0.969
      ]
     ]
    }
   ],
   "check": {
    "by": "gpt-6-luna",
    "named": "Nissl bodies (rough endoplasmic reticulum); Nucleus; Axon terminals",
    "person": false
   }
  },
  {
   "name": "airways",
   "kind": "image",
   "file": "items/airways-c84aa0f0.webp",
   "tags": [
    "lung airways",
    "alveoli",
    "bronchi",
    "capillaries"
   ],
   "meaning": "inside of a lung at small scale: an air tube entering at the top left, branching into smaller tubes that end in clusters of round air sacs, wrapped in a net of blue and red blood vessels",
   "aspect": 0.734,
   "credit": "Lung airways: Servier Medical Art, CC BY 4.0",
   "parts": [
    {
     "name": "bronchus",
     "at": [
      0.12,
      0.18
     ],
     "region": [
      [
       0.149,
       0.18
      ],
      [
       0.145,
       0.191
      ],
      [
       0.135,
       0.198
      ],
      [
       0.12,
       0.201
      ],
      [
       0.105,
       0.198
      ],
      [
       0.095,
       0.191
      ],
      [
       0.091,
       0.18
      ],
      [
       0.095,
       0.169
      ],
      [
       0.105,
       0.162
      ],
      [
       0.12,
       0.159
      ],
      [
       0.135,
       0.162
      ],
      [
       0.145,
       0.169
      ]
     ]
    },
    {
     "name": "cluster of alveoli",
     "at": [
      0.26,
      0.62
     ],
     "region": [
      [
       0.289,
       0.62
      ],
      [
       0.285,
       0.631
      ],
      [
       0.275,
       0.638
      ],
      [
       0.26,
       0.641
      ],
      [
       0.245,
       0.638
      ],
      [
       0.235,
       0.631
      ],
      [
       0.231,
       0.62
      ],
      [
       0.235,
       0.609
      ],
      [
       0.245,
       0.602
      ],
      [
       0.26,
       0.599
      ],
      [
       0.275,
       0.602
      ],
      [
       0.285,
       0.609
      ]
     ]
    },
    {
     "name": "capillary network around the alveoli",
     "at": [
      0.75,
      0.83
     ],
     "region": [
      [
       0.779,
       0.83
      ],
      [
       0.775,
       0.841
      ],
      [
       0.765,
       0.848
      ],
      [
       0.75,
       0.851
      ],
      [
       0.735,
       0.848
      ],
      [
       0.725,
       0.841
      ],
      [
       0.721,
       0.83
      ],
      [
       0.725,
       0.819
      ],
      [
       0.735,
       0.812
      ],
      [
       0.75,
       0.809
      ],
      [
       0.765,
       0.812
      ],
      [
       0.775,
       0.819
      ]
     ]
    }
   ],
   "check": {
    "by": "gpt-6-luna",
    "named": "Bronchus; Alveolar sac (cluster of alveoli); Pulmonary capillary network surrounding the alveoli",
    "person": false
   }
  },
  {
   "name": "cell",
   "kind": "image",
   "file": "items/cell-f53aeb40.webp",
   "tags": [
    "cell",
    "nucleus",
    "cytoplasm"
   ],
   "meaning": "one cell: a large round purple nucleus inside a teal body, with a thin dark outline",
   "aspect": 1.073,
   "credit": "Cell: Servier Medical Art, CC BY 4.0",
   "parts": [
    {
     "name": "nucleus",
     "at": [
      0.5,
      0.5
     ],
     "region": [
      [
       0.531,
       0.5
      ],
      [
       0.527,
       0.517
      ],
      [
       0.515,
       0.529
      ],
      [
       0.5,
       0.533
      ],
      [
       0.485,
       0.529
      ],
      [
       0.473,
       0.517
      ],
      [
       0.469,
       0.5
      ],
      [
       0.473,
       0.483
      ],
      [
       0.485,
       0.471
      ],
      [
       0.5,
       0.467
      ],
      [
       0.515,
       0.471
      ],
      [
       0.527,
       0.483
      ]
     ]
    }
   ],
   "check": {
    "by": "gpt-6-luna",
    "named": "Nucleus",
    "person": false
   }
  }
 ]
}
`;export{e as default};