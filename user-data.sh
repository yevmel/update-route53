#!/bin/bash
curl -fsSL https://get.docker.com | bash
sudo usermod -aG docker ubuntu
sudo su ubuntu
docker run --rm --name nginx -d -p 80:80 nginx:latest
