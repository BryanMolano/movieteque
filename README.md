<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

# Movieteque API RESTful

1. clonar proyecto
2. ```
   npm install
   ```
3. clonar el archivo ```.env.template``` y renombrarlo a ```.env```

4. cambiar las variables de entorno
5. levantar la base de datos

```
docker-compose up -d
```

6. este proyecto actualmente no cuenta con seed 

7. levantar: ```npm run start:dev```

8. pruebas: ```npm test``` y ```npm run test:e2e```. La segunda levanta su propia base de datos desechable: necesita docker, y no toca la del paso 5

9. en producción las tablas no cambian solas: los cambios están en la carpeta ```sql``` y se corren a mano, en orden, antes de publicar la API que los necesita
