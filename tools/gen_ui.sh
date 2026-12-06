#!/bin/sh
# Builds the crew-card sprites with PhotoCraft's CLI (AppImage in ../tools/photocraft). Output: public/ui/*.png
P="$(dirname "$0")/../../tools/photocraft/photocraft-0.24.1-linux-x86_64.AppImage"
O="$(dirname "$0")/../public/ui"; mkdir -p "$O"
N=10285a
pc() { "$P" --cli run "$@" >/dev/null; }
new() { echo "{\"width\":$1,\"height\":$2,\"background\":\"transparent\"}"; }

# Yellow pill button (9-slice)
pc --new "$(new 360 160)" \
 --cmd shape.create --params '{"kind":"roundedRect","rect":[24,20,312,104],"radii":52,"fill":"#ffc419","stroke":{"width":10,"color":"#'$N'","align":"outside"}}' \
 --cmd layer.layerStyle.gradientOverlay --params '{"stops":[[0,"#ffe978"],[0.5,"#ffc419"],[1,"#f5a30a"]],"angle":270}' \
 --cmd layer.layerStyle.bevelEmboss --params '{"style":"inner","technique":"smooth","depth":60,"size":10,"direction":"up","angle":120,"altitude":55}' \
 --cmd layer.layerStyle.dropShadow --params '{"distance":12,"size":0,"color":"#'$N'","opacity":100,"angle":90}' \
 --out "$O/btn.png"

# Step pill (9-slice)
pc --new "$(new 240 120)" \
 --cmd shape.create --params '{"kind":"roundedRect","rect":[10,10,220,90],"radii":45,"fill":"#fff8e6","stroke":{"width":4,"color":"#dccaa0","align":"outside"}}' \
 --cmd layer.layerStyle.innerShadow --params '{"distance":4,"size":6,"color":"#c9b27c","opacity":55,"angle":90}' \
 --cmd layer.layerStyle.dropShadow --params '{"distance":5,"size":2,"color":"#b8a276","opacity":60,"angle":90}' \
 --out "$O/pill.png"

# Number badge
pc --new "$(new 112 112)" \
 --cmd shape.create --params '{"kind":"ellipse","rect":[10,8,92,92],"fill":"#2a6fe0","stroke":{"width":6,"color":"#'$N'","align":"outside"}}' \
 --cmd layer.layerStyle.gradientOverlay --params '{"stops":[[0,"#5fa2ff"],[1,"#1b4fb8"]],"angle":270}' \
 --cmd layer.layerStyle.bevelEmboss --params '{"style":"inner","technique":"smooth","depth":70,"size":8,"direction":"up","angle":120,"altitude":55}' \
 --cmd layer.layerStyle.dropShadow --params '{"distance":4,"size":0,"color":"#'$N'","opacity":80,"angle":90}' \
 --out "$O/badge.png"

# Title banner (9-slice)
pc --new "$(new 400 140)" \
 --cmd shape.create --params '{"kind":"roundedRect","rect":[16,14,368,100],"radii":50,"fill":"#2a6fe0","stroke":{"width":8,"color":"#'$N'","align":"outside"}}' \
 --cmd layer.layerStyle.gradientOverlay --params '{"stops":[[0,"#4f93ff"],[1,"#1b4fb8"]],"angle":270}' \
 --cmd layer.layerStyle.bevelEmboss --params '{"style":"inner","technique":"smooth","depth":60,"size":9,"direction":"up","angle":120,"altitude":55}' \
 --cmd layer.layerStyle.dropShadow --params '{"distance":8,"size":0,"color":"#'$N'","opacity":100,"angle":90}' \
 --out "$O/banner.png"

# Card frame (9-slice): blue rim, cream face
pc --new "$(new 320 320)" \
 --cmd shape.create --params '{"kind":"roundedRect","rect":[16,16,288,288],"radii":72,"fill":"#2a6fe0","stroke":{"width":10,"color":"#'$N'","align":"outside"}}' \
 --cmd layer.layerStyle.gradientOverlay --params '{"stops":[[0,"#4f93ff"],[1,"#1b4fb8"]],"angle":270}' \
 --cmd shape.create --params '{"kind":"roundedRect","rect":[40,40,240,240],"radii":52,"fill":"#f6ecd2","stroke":{"width":4,"color":"#'$N'","align":"outside"}}' \
 --cmd layer.layerStyle.innerShadow --params '{"distance":0,"size":14,"color":"#d8c89c","opacity":70,"angle":90}' \
 --out "$O/card.png"

# Water splash: rounded star burst + droplets, each outlined
S='"fill":"#58b8ff","stroke":{"width":7,"color":"#'$N'","align":"outside"}'
pc --new "$(new 240 220)" \
 --cmd shape.create --params '{"kind":"star","sides":7,"starRatio":0.5,"cornerRadius":16,"rect":[40,50,150,150],'$S'}' \
 --cmd shape.create --params '{"kind":"ellipse","rect":[150,18,44,44],'$S'}' \
 --cmd shape.create --params '{"kind":"ellipse","rect":[24,28,30,30],'$S'}' \
 --cmd shape.create --params '{"kind":"ellipse","rect":[200,100,24,24],'$S'}' \
 --cmd shape.create --params '{"kind":"ellipse","rect":[78,90,36,26],"fill":"#c4e8ff"}' \
 --out "$O/splash.png"
