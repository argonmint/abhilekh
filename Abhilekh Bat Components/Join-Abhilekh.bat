@echo off
cd /d "%~dp0"
for %%F in (Abhilekh.part0 Abhilekh.part1 Abhilekh.part2 Abhilekh.part3) do if not exist %%F (echo Missing %%F - download all four parts into this folder. & pause & exit /b 1)
copy /b Abhilekh.part0+Abhilekh.part1+Abhilekh.part2+Abhilekh.part3 Abhilekh-1.0.0-portable.exe >nul
certutil -hashfile Abhilekh-1.0.0-portable.exe SHA256 | find /i "788b7d5b9ac0b5de319fe25eef6202641593fb974aad540d3b7ef04b22dd065f" >nul && (echo Done. Abhilekh-1.0.0-portable.exe is ready.) || (echo The file is incomplete. Download the parts again.)
pause
