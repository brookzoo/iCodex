@echo off
chcp 65001 >nul
cd /d "%~dp0"
set GIT_EDITOR=true
set GIT_SEQUENCE_EDITOR=true

echo Finishing publish to github.com/brookzoo/iCodex ...
echo.
git add -A
git rebase --continue

echo.
echo Pushing ...
git push -u origin main

echo.
git log --oneline -3
echo.
echo Done. Open https://github.com/brookzoo/iCodex to verify.
pause
