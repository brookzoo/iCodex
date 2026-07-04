@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ============================================
echo  Publish iCodex to github.com/brookzoo/iCodex
echo ============================================

where git >nul 2>&1 || (echo [ERROR] git not found: https://git-scm.com/download/win ^& pause ^& exit /b 1)

if exist ".git\config.lock" del /f ".git\config.lock" >nul 2>&1
git rev-parse --verify HEAD >nul 2>&1
if errorlevel 1 (
  if exist ".git" rmdir /s /q ".git"
  git init -b main
)

git config user.name "brookzoo"
git config user.email "spvchrv77m@privaterelay.appleid.com"

git add -A
git commit -m "iCodex v0.1.0: quota / model switch / session manager" >nul 2>&1

git remote remove origin >nul 2>&1
git remote add origin https://github.com/brookzoo/iCodex.git

echo.
echo Pushing ... (a GitHub login window may pop up on first push)
git push -u origin main
if errorlevel 1 (
  echo.
  echo Direct push failed, trying to merge remote first ...
  git pull --rebase origin main --allow-unrelated-histories
  git push -u origin main
)

echo.
echo Done. Check https://github.com/brookzoo/iCodex
pause
