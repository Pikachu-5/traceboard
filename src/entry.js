// The public example never mounts the workspace, even with an existing session.
// Keep its imports independent of auth, user storage, source imports and model clients.
if (location.pathname === '/demo' || location.pathname === '/demo/') {
  import('./judge/JudgePreview.jsx')
} else {
  import('./main.jsx')
}
