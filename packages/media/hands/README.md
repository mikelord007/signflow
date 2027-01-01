# Hand tracking model

`hand_landmarker.task` is the unmodified MediaPipe Hand Landmarker model
(float16, version 1) from Google's model storage:
<https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task>.
SHA-256 `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`.
It is distributed under the Apache License 2.0, like the `@mediapipe/tasks-vision`
runtime that loads it. The desktop build lists both in `licenses.txt`.

Only the desktop build ships it, for My Signs. It finds 21 points on each hand
on this computer. It does not identify anyone and sends nothing anywhere.
